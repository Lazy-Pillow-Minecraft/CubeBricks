import { ANIMATION_CHANNELS, restChannel } from '../channels.js';
import { animationVector } from '../keys/keyframes.js';
import { normalizeAnimations } from '../model.js';
import { negateMolangSource } from '../../common/molang/source.js';
import { channelTransitions, syncTrackTransitions } from '../keys/transitions.js';
import { normalizeEasing } from '../curves/easing.js';
import { writeTransitionChannel, nativeGeckoSegment } from './transition-export.js';
import { inlineAnimationConstants } from '../molang/numeric-constants.js';
import { portableMolangSource, bedrockMolangSource, geckoMolangSource } from './molang-source.js';

const clone = (value) => structuredClone(value);
const object = (value) => value && typeof value === 'object' && !Array.isArray(value);
const time = (value) => Number(Number(value).toPrecision(12));
const signs = (channel) => (channel === 'position' ? [-1, 1, 1] : channel === 'rotation' ? [-1, -1, 1] : [1, 1, 1]);
function flip(values, channel) {
  return values.map((value, axis) =>
    signs(channel)[axis] > 0
      ? value
      : typeof value === 'number'
        ? value === 0
          ? 0
          : -value
        : portableMolangSource(negateMolangSource(value))
  );
}
// BBmodel and project serialization can reorder object fields. Compare content,
// not insertion order, so untouched channels retain their original timestamps.
const canonical = (value) =>
  Array.isArray(value)
    ? value.map(canonical)
    : object(value)
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, canonical(value[key])])
        )
      : value;
const fingerprint = (track, channel, fps) =>
  JSON.stringify(
    canonical({
      keys: (track[channel] || []).map((key) => ({ ...key, frame: time(key.frame / fps) })),
      segments: channelTransitions(track, channel).map((segment) => ({
        ...segment,
        from: time(segment.from / fps),
        to: time(segment.to / fps)
      }))
    })
  );
const loopMode = (value) => (value === true ? 'loop' : value === 'hold_on_last_frame' ? 'hold' : 'once');
const nativeLoop = (value) => (value === 'loop' ? true : value === 'hold' ? 'hold_on_last_frame' : false);

function readChannel(value, channel, fps) {
  const unwrap = (value) => (object(value) && value.vector !== undefined ? value.vector : value);
  const vector = (value) => flip(animationVector(unwrap(value), restChannel(channel)), channel);
  const uniform = (value) => !Array.isArray(unwrap(value)) || unwrap(value).length === 1;
  const factors = signs(channel).map((value) => value / signs(channel)[0]);
  const uniformInfo = (value) => (uniform(value) ? { uniform: true, uniformFactors: factors } : {});
  if (!object(value) || value.vector !== undefined)
    return [{ frame: 0, value: vector(value), ...uniformInfo(unwrap(value)) }];
  return Object.entries(value)
    .flatMap(([stamp, item]) => {
      const seconds = Number(stamp);
      if (!Number.isFinite(seconds) || seconds < 0) return [];
      if (!object(item)) return [{ frame: seconds * fps, value: vector(item), ...uniformInfo(item) }];
      const outgoing = item.vector ?? item.post ?? item.pre;
      return [
        {
          frame: seconds * fps,
          value: vector(outgoing),
          ...uniformInfo(unwrap(outgoing)),
          ...(item.pre !== undefined
            ? { pre: vector(item.pre), ...(uniform(item.pre) ? { uniformPre: true, uniformPreFactors: factors } : {}) }
            : {}),
          ...(item.lerp_mode ? { lerpMode: item.lerp_mode } : {}),
          ...(item.easing
            ? { incomingEasing: normalizeEasing(item.easing), incomingArgs: clone(item.easingArgs || []) }
            : {}),
          nativeData: clone(item)
        }
      ];
    })
    .sort((a, b) => a.frame - b.frame);
}

function readTrack(settings, fps) {
  const track = Object.fromEntries(
    ANIMATION_CHANNELS.map((channel) => [
      channel,
      settings[channel] === undefined ? [] : readChannel(settings[channel], channel, fps)
    ])
  );
  track.transitions = Object.fromEntries(
    ANIMATION_CHANNELS.map((channel) => [
      channel,
      channelTransitions(track, channel).map((segment, index) => {
        const right = track[channel][index + 1];
        return right.incomingEasing ? { ...segment, type: right.incomingEasing, args: right.incomingArgs } : segment;
      })
    ])
  );
  for (const channel of ANIMATION_CHANNELS)
    for (const key of track[channel]) {
      delete key.incomingEasing;
      delete key.incomingArgs;
    }
  return syncTrackTransitions(track);
}

export function isBedrockAnimationDocument(data) {
  return object(data?.animations) && !data.meta?.model_format && !Array.isArray(data.elements);
}

export function importBedrockAnimations(data, project, boneNames, fps = 24) {
  if (!isBedrockAnimationDocument(data)) throw Error('ui.animation-invalid-file');
  const byName = new Map([...boneNames].map(([uid, name]) => [name, uid]));
  for (const group of project.groups)
    if (!byName.has(group.name) && project.groups.filter((other) => other.name === group.name).length === 1)
      byName.set(group.name, group.uid);
  const document = Object.fromEntries(
    Object.entries(data).filter(([key]) => !['animations', 'format_version'].includes(key))
  );
  return Object.entries(data.animations).map(([name, source]) => {
    if (!object(source)) throw Error('ui.animation-invalid-file');
    const tracks = Object.create(null),
      bindings = Object.create(null);
    let duration = 0;
    for (const [bone, settings] of Object.entries(source.bones || {})) {
      const uid = byName.get(bone);
      if (!uid || !object(settings)) continue;
      if (tracks[uid]) throw Error('ui.animation-ambiguous-bone');
      bindings[uid] = bone;
      tracks[uid] = readTrack(settings, fps);
      for (const channel of ANIMATION_CHANNELS)
        for (const key of tracks[uid][channel]) duration = Math.max(duration, key.frame / fps);
    }
    // Unmatched bones and effects also contribute to the asset's duration.
    for (const settings of Object.values(source.bones || {}))
      for (const channel of ANIMATION_CHANNELS) {
        if (object(settings?.[channel]))
          for (const stamp of Object.keys(settings[channel]))
            if (Number.isFinite(Number(stamp))) duration = Math.max(duration, Number(stamp));
      }
    for (const field of ['timeline', 'particle_effects', 'sound_effects'])
      for (const stamp of Object.keys(source[field] || {})) {
        if (Number.isFinite(Number(stamp))) duration = Math.max(duration, Number(stamp));
      }
    const length = Number.isFinite(source.animation_length) ? Math.max(duration, source.animation_length) : duration;
    const clip = normalizeAnimations([
      {
        uid: crypto.randomUUID(),
        name,
        fps,
        length: length * fps,
        loop: loopMode(source.loop),
        tracks,
        native: {
          animation: clone(source),
          document: clone(document),
          formatVersion: data.format_version || '1.8.0',
          identifier: name,
          dialect: /"(?:vector|easing|easingArgs)"\s*:/.test(JSON.stringify(source.bones || {})) ? 'gecko' : 'bedrock',
          nameAtImport: name,
          durationAtImport: length,
          loopAtImport: loopMode(source.loop),
          bindings,
          preserveStarts: Object.keys(bindings),
          unboundNames: Object.keys(source.bones || {}).filter((bone) => !Object.values(bindings).includes(bone)),
          hasDynamic:
            /"(?:timeline|sound_effects|particle_effects|relative_to|anim_time_update|blend_weight|start_delay|loop_delay)"/.test(
              JSON.stringify(source)
            ) ||
            Object.values(tracks).some((track) =>
              ANIMATION_CHANNELS.some((channel) =>
                track[channel].some((key) =>
                  [...key.value, ...(key.pre || [])].some((value) => typeof value === 'string')
                )
              )
            )
        }
      }
    ])[0];
    clip.native.baselines = Object.fromEntries(
      Object.entries(clip.tracks).map(([uid, track]) => [
        uid,
        Object.fromEntries(ANIMATION_CHANNELS.map((channel) => [channel, fingerprint(track, channel, fps)]))
      ])
    );
    return clip;
  });
}

function writeChannel(track, channel, fps, gecko) {
  const keys = track[channel];
  const encode = (key, pre = false) => {
    const result = flip(pre ? key.pre : key.value, channel);
    return (pre ? key.uniformPre : key.uniform) && result.every((value) => value === result[0]) ? result[0] : result;
  };
  const extrasOf = (key) => {
    const extras = clone(key.nativeData || {});
    for (const field of ['vector', 'easing', 'easingArgs', 'lerp_mode', 'pre', 'post']) delete extras[field];
    return extras;
  };
  if (gecko || channelTransitions(track, channel).some((segment) => segment.type !== 'linear')) {
    const result = writeTransitionChannel(track, channel, fps, (values) => flip(values, channel), gecko);
    for (const key of keys) {
      const stamp = String(key.frame / fps),
        extras = extrasOf(key);
      if (!Object.keys(extras).length) continue;
      result[stamp] = { ...extras, ...(object(result[stamp]) ? result[stamp] : { post: result[stamp] }) };
    }
    return result;
  }
  if (keys.length === 1 && keys[0].frame === 0 && !keys[0].pre && !keys[0].lerpMode && !keys[0].nativeData)
    return encode(keys[0]);
  return Object.fromEntries(
    keys.map((key, index) => {
      const value = encode(key),
        hasPre = key.pre !== undefined,
        extras = extrasOf(key);
      const entry =
        hasPre || Object.keys(extras).length
          ? { ...extras, ...(hasPre ? { pre: encode(key, true) } : {}), post: value }
          : value;
      return [String(key.frame / fps), entry];
    })
  );
}

const slug = (value) =>
  String(value || '')
    .replace(/[^a-zA-Z0-9_.-]/g, '_')
    .replace(/^_+|_+$/g, '') || 'model';

// Apply the target syntax to the finished channel, including linear channels
// and unchanged imported channels. Reusing native metadata must not bypass
// numeric/axis compatibility fixes or rewrite unrelated custom key fields.
function formatChannel(value, format) {
  if (typeof value === 'string') return format(value);
  if (Array.isArray(value)) return value.map((entry) => formatChannel(entry, format));
  if (!object(value)) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [
      key,
      ['pre', 'post', 'vector'].includes(key) || Number.isFinite(Number(key)) ? formatChannel(entry, format) : entry
    ])
  );
}

const recompileGeckoChannel = (track, channel) =>
  JSON.stringify(track[channel]).toLowerCase().includes('key_frame_lerp_time') ||
  track[channel]?.some((key) => key.pre) ||
  channelTransitions(track, channel).some((segment) => !nativeGeckoSegment(segment));
export function exportBedrockAnimations(
  clips,
  boneNames,
  projectName = 'model',
  { gecko = false, variables = [] } = {}
) {
  const animations = Object.create(null),
    document = Object.create(null);
  let version = '1.8.0';
  for (const clip of inlineAnimationConstants(clips, variables)) {
    for (const [key, value] of Object.entries(clip.native?.document || {})) {
      if (Object.hasOwn(document, key) && JSON.stringify(document[key]) !== JSON.stringify(value))
        throw Error('ui.animation-document-conflict');
      document[key] = clone(value);
    }
    if (
      clip.native?.formatVersion &&
      clip.native.formatVersion.split('.').reduce((n, v) => n * 1000 + Number(v), 0) >
        version.split('.').reduce((n, v) => n * 1000 + Number(v), 0)
    )
      version = clip.native.formatVersion;
    const name =
      clip.native && clip.name === clip.native.nameAtImport
        ? clip.native.identifier
        : clip.name.startsWith('animation.')
          ? slug(clip.name)
          : `animation.${slug(projectName)}.${slug(clip.name)}`;
    if (Object.hasOwn(animations, name)) throw Error('ui.animation-duplicate-identifier');
    const source = clone(clip.native?.animation || {});
    const bones = Object.assign(Object.create(null), source.bones || {});
    const sameDialect = (clip.native?.dialect || 'bedrock') === (gecko ? 'gecko' : 'bedrock');
    for (const oldName of clip.native?.unboundNames || []) {
      const bone = bones[oldName],
        track = readTrack(bone, clip.fps);
      for (const channel of ANIMATION_CHANNELS)
        if (track[channel].length && (!sameDialect || (gecko && recompileGeckoChannel(track, channel))))
          bone[channel] = writeChannel(track, channel, clip.fps, gecko);
    }
    for (const oldName of Object.values(clip.native?.bindings || {})) delete bones[oldName];
    for (const [uid, track] of Object.entries(clip.tracks)) {
      const oldName = clip.native?.bindings?.[uid],
        target = boneNames.get(uid) || oldName;
      if (!target) continue;
      if (Object.hasOwn(bones, target)) throw Error('ui.animation-ambiguous-bone');
      const bone = clone(clip.native?.animation?.bones?.[oldName] || {});
      for (const channel of ANIMATION_CHANNELS) {
        if (
          sameDialect &&
          !(gecko && recompileGeckoChannel(track, channel)) &&
          clip.native?.baselines?.[uid]?.[channel] === fingerprint(track, channel, clip.fps)
        )
          continue;
        if (track[channel]?.length) {
          const encoded = writeChannel(track, channel, clip.fps, gecko);
          const extras = object(bone[channel])
            ? Object.fromEntries(Object.entries(bone[channel]).filter(([stamp]) => !Number.isFinite(Number(stamp))))
            : {};
          bone[channel] = object(encoded) ? { ...extras, ...encoded } : encoded;
        } else delete bone[channel];
      }
      bones[target] = bone;
    }
    const format = gecko ? geckoMolangSource : bedrockMolangSource;
    for (const bone of Object.values(bones))
      for (const channel of ANIMATION_CHANNELS)
        if (bone[channel] !== undefined) bone[channel] = formatChannel(bone[channel], format);
    if (Object.keys(bones).length || source.bones !== undefined) source.bones = bones;
    if (!clip.native || clip.loop !== clip.native.loopAtImport) source.loop = nativeLoop(clip.loop || 'loop');
    if (!clip.native || Math.abs(clip.length / clip.fps - clip.native.durationAtImport) > 1e-10)
      source.animation_length = clip.length / clip.fps;
    animations[name] = source;
  }
  return { ...document, format_version: version, animations };
}
