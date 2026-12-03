import { ANIMATION_CHANNELS, restChannel } from '../channels.js';
import { findAnimationKey } from './keyframes.js';
import { channelTransitions, syncTrackTransitions, simplifyTrackTransitions } from './transitions.js';
import { setAnimationKey } from '../model.js';
import { captureCurveSource, sliceCurve } from '../curves/custom-curve.js';
import { materializeCurveFunctions } from '../curves/curve-function-sources.js';

// Called only by the timeline's explicit + actions. Ordinary live transform
// recording keeps its existing key-writing behavior.
export function insertAnimationKey(clip, uid, channel, frame, value, options) {
  if (!clip || !ANIMATION_CHANNELS.includes(channel) || !Number.isFinite(frame) || frame < 0) return false;
  const track = clip.tracks[uid],
    keys = track?.[channel] || [];
  if (findAnimationKey(keys, frame)) return false;
  const segments = channelTransitions(track, channel);
  const split = segments.findIndex((segment) => segment.from < frame && segment.to > frame);
  const replacements = [];
  for (let index = 0; index < segments.length; index++) {
    const segment = segments[index];
    // Only the interval actually cut gets split. Neighbouring splines keep
    // reading the live neighbouring keys, including the newly inserted key.
    if (index !== split) {
      replacements.push(structuredClone(segment));
      continue;
    }
    const source = captureCurveSource(keys, segments, index);
    const u = (frame - segment.from) / (segment.to - segment.from);
    const part = (from, to, start, end) => ({
      from,
      to,
      type: 'custom',
      args: [],
      curve: sliceCurve(source, start, end)
    });
    replacements.push(part(segment.from, frame, 0, u), part(frame, segment.to, u, 1));
  }
  setAnimationKey(clip, uid, channel, frame, value || restChannel(channel), options);
  const updated = clip.tracks[uid];
  updated.transitions ||= {};
  const byRange = new Map(replacements.map((segment) => [`${segment.from}:${segment.to}`, segment]));
  updated.transitions[channel] = channelTransitions(updated, channel).map(
    (segment) => byRange.get(`${segment.from}:${segment.to}`) || segment
  );
  if (!options?.nativeCurves) simplifyTrackTransitions(updated, channel);
  syncTrackTransitions(updated);
  if (!options?.nativeCurves) materializeCurveFunctions(updated, channel);
  return true;
}
