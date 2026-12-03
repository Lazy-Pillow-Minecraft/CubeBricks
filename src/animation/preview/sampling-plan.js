import { ANIMATION_CHANNELS, restChannel } from '../channels.js';
import { sampleChannel } from '../keys/keyframes.js';
import { channelTransitions } from '../keys/transitions.js';
import { curveExpressions } from '../curves/custom-curve.js';
import { animationCurveOptions } from '../../common/core/animation-format.js';

export const samePose = (a, b) =>
  a && ANIMATION_CHANNELS.every((channel) => a[channel].every((value, axis) => value === b[channel][axis]));

// Plans are disposable runtime data. They retain active expression programs
// independently of the general-purpose LRU and preserve bone/channel order.
export function createSamplingPlan(project, clip, revision, runtime, previous = null) {
  const curveOptions = animationCurveOptions(project);
  const sources = new Set();
  for (const value of [clip.native?.animation?.blend_weight, clip.native?.animation?.anim_time_update])
    if (typeof value === 'string') sources.add(value);
  const entries = [],
    poses = new Map(),
    rawPoses = new Map();
  for (const group of project.groups) {
    const rest = Object.fromEntries(ANIMATION_CHANNELS.map((channel) => [channel, restChannel(channel)]));
    poses.set(group.uid, rest);
    rawPoses.set(group.uid, rest);
    const track = clip.tracks[group.uid];
    if (!track || !ANIMATION_CHANNELS.some((channel) => track[channel]?.length)) continue;
    const channels = ANIMATION_CHANNELS.map((channel) => {
      const keys = track[channel] || [];
      let expressions = false;
      for (const key of keys)
        for (const value of [...key.value, ...(key.pre || [])]) {
          if (typeof value === 'string') {
            sources.add(value);
            expressions = true;
          }
        }
      for (const segment of track.transitions?.[channel] || [])
        for (const value of [...(segment.args || []), ...curveExpressions(segment.curve, curveOptions)]) {
          if (typeof value === 'string') {
            sources.add(value);
            expressions = true;
          }
        }
      const constant = !expressions && keys.length <= 1 && !keys[0]?.pre;
      return {
        channel,
        keys,
        transitions: channelTransitions(track, channel),
        cursor: { index: -1 },
        constant,
        expressions,
        value: constant ? sampleChannel(keys, Infinity, channel) : null
      };
    });
    entries.push({
      uid: group.uid,
      channels,
      constant: channels.every((item) => item.constant),
      constantPose: Object.fromEntries(channels.map((item) => [item.channel, item.value]))
    });
  }
  const engine = sources.size ? runtime() : null;
  const programs = new Map(
    [...sources].map((source) => [source, previous?.programs.get(source) || engine.compile(source)])
  );
  const updateLerp = engine?.queryWriter('key_frame_lerp_time');
  for (const entry of entries)
    if (entry.channels.some((item) => item.expressions))
      entry.evaluate = (value, fallback, info) => {
        updateLerp(info.lerp);
        return engine.evaluate(value, {
          fallback,
          thisValue: fallback,
          program: programs.get(value),
          location: { clip: clip.uid, bone: entry.uid, channel: info.channel, axis: info.axis }
        });
      };
  return { project, clip, revision, entries, poses, rawPoses, programs, updateLerp, curveOptions };
}
