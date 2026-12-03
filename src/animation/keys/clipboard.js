import { constrainAnimationEnd, ensureAnimationStart } from '../model.js';
import { findAnimationKey } from './keyframes.js';
import { expandAnimationKeySelection } from '../timeline/selection.js';
import { channelTransitions, syncTrackTransitions } from './transitions.js';

export function copyAnimationKeys(project, clip, selection) {
  const groups = new Map();
  for (const item of expandAnimationKeySelection(selection, clip)) {
    const node = project.getNode(item.uid),
      key = findAnimationKey(clip.tracks[item.uid][item.channel], item.frame);
    if (!node || !key) continue;
    if (!groups.has(item.uid)) groups.set(item.uid, { uid: item.uid, name: node.name, channels: {} });
    const channels = groups.get(item.uid).channels;
    (channels[item.channel] ||= { keys: [], segments: [] }).keys.push(structuredClone(key));
  }
  for (const group of groups.values())
    for (const [channel, data] of Object.entries(group.channels)) {
      data.keys.sort((a, b) => a.frame - b.frame);
      const frames = new Set(data.keys.map((key) => key.frame));
      data.segments = structuredClone(
        channelTransitions(clip.tracks[group.uid], channel).filter(
          (segment) => frames.has(segment.from) && frames.has(segment.to)
        )
      );
    }
  return groups.size ? { kind: 'keys', groups: [...groups.values()] } : null;
}

// Match multiple source groups by name, consuming each destination once.
// Prefer the original group among equally named destinations in this project.
function namedTargets(project, groups) {
  const used = new Set(),
    byName = new Map();
  for (const group of project.groups) {
    if (!byName.has(group.name)) byName.set(group.name, []);
    byName.get(group.name).push(group);
  }
  return groups.map((source) => {
    const matches = (byName.get(source.name) || []).filter((group) => !used.has(group.uid));
    const target = matches.find((group) => group.uid === source.uid) || matches[0];
    if (target) used.add(target.uid);
    return [source, target];
  });
}

export function planAnimationKeyPaste(project, packet, { uid, channel = null, frame = 0 } = {}) {
  const empty = { keys: [], segments: [] };
  if (packet?.kind !== 'keys') return empty;
  const channels = new Set(packet.groups.flatMap((group) => Object.keys(group.channels)));
  if (channel && channels.size === 1 && !channels.has(channel)) return empty;
  const targets =
    packet.groups.length === 1 ? [[packet.groups[0], project.getNode(uid)]] : namedTargets(project, packet.groups);
  const matched = targets.filter(([, target]) => target?.type === 'group');
  if (!matched.length) return empty;
  let earliest = Infinity;
  for (const [source] of matched)
    for (const data of Object.values(source.channels))
      for (const key of data.keys) earliest = Math.min(earliest, key.frame);
  const offset = Math.max(0, Number(frame) || 0) - earliest,
    result = { keys: [], segments: [] };
  for (const [source, target] of matched)
    for (const [channel, data] of Object.entries(source.channels)) {
      for (const key of data.keys)
        result.keys.push({ uid: target.uid, channel, key: { ...key, frame: key.frame + offset } });
      for (const segment of data.segments)
        result.segments.push({
          uid: target.uid,
          channel,
          segment: { ...segment, from: segment.from + offset, to: segment.to + offset }
        });
    }
  return result;
}

export function pasteAnimationKeys(clip, plan) {
  const rows = new Map(),
    touched = new Set();
  for (const item of plan.keys) {
    const id = `${item.uid}:${item.channel}`;
    if (!rows.has(id)) rows.set(id, { uid: item.uid, channel: item.channel, keys: [] });
    rows.get(id).keys.push(structuredClone(item.key));
    touched.add(item.uid);
  }
  for (const { uid, channel, keys } of rows.values()) {
    const track = (clip.tracks[uid] ||= {}),
      frames = new Set(keys.map((key) => key.frame));
    track[channel] = [...(track[channel] || []).filter((key) => !frames.has(key.frame)), ...keys].sort(
      (a, b) => a.frame - b.frame
    );
  }
  for (const { uid, channel, segment } of plan.segments) {
    const track = clip.tracks[uid];
    track.transitions ||= {};
    (track.transitions[channel] ||= []).push(structuredClone(segment));
  }
  for (const uid of touched) {
    ensureAnimationStart(clip, uid);
    syncTrackTransitions(clip.tracks[uid]);
  }
  clip.length = constrainAnimationEnd(clip, clip.length);
  return plan.keys.map(({ uid, channel, key }) => ({ clipUid: clip.uid, uid, channel, frame: key.frame }));
}

export function removeAnimationKeys(clip, selection) {
  const touched = new Set(),
    rows = new Map();
  for (const { uid, channel, frame } of expandAnimationKeySelection(selection, clip)) {
    const id = `${uid}:${channel}`;
    if (!rows.has(id)) rows.set(id, { uid, channel, frames: new Set() });
    rows.get(id).frames.add(frame);
    touched.add(uid);
  }
  for (const { uid, channel, frames } of rows.values()) {
    clip.tracks[uid][channel] = clip.tracks[uid][channel].filter((key) => !frames.has(key.frame));
  }
  for (const uid of touched) {
    ensureAnimationStart(clip, uid);
    syncTrackTransitions(clip.tracks[uid]);
  }
}

export function copyAnimationClip(project, clip) {
  return {
    kind: 'animation',
    clip: structuredClone(clip),
    groups: Object.keys(clip.tracks).map((uid) => ({ uid, name: project.getNode(uid)?.name || '' }))
  };
}

export function pastedAnimationClip(project, packet) {
  if (packet?.kind !== 'animation') return null;
  const clip = structuredClone(packet.clip),
    names = namedTargets(project, packet.groups);
  const mapping = new Map(
    names
      .map(([source, target]) => [source.uid, project.getNode(source.uid)?.type === 'group' ? source.uid : target?.uid])
      .filter(([, uid]) => uid)
  );
  const remap = (value) =>
    Object.fromEntries(
      Object.entries(value || {})
        .filter(([uid]) => mapping.has(uid))
        .map(([uid, data]) => [mapping.get(uid), data])
    );
  clip.uid = crypto.randomUUID();
  const base = clip.name || 'animation';
  let name = base,
    index = 2;
  while (project.animations.some((animation) => animation.name === name)) name = `${base}${index++}`;
  clip.name = name;
  clip.tracks = remap(clip.tracks);
  if (clip.preserveStarts) clip.preserveStarts = clip.preserveStarts.map((uid) => mapping.get(uid)).filter(Boolean);
  if (clip.native) {
    clip.native.bindings = remap(clip.native.bindings);
    clip.native.baselines = remap(clip.native.baselines);
    if (clip.native.preserveStarts)
      clip.native.preserveStarts = clip.native.preserveStarts.map((uid) => mapping.get(uid)).filter(Boolean);
  }
  clip.length = constrainAnimationEnd(clip, clip.length);
  return clip;
}
