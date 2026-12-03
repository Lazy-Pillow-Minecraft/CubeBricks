import { ANIMATION_CHANNELS, constrainAnimationEnd, ensureAnimationStart } from '../model.js';
import { expandAnimationKeySelection, matchesAnimationKey } from './selection.js';
import { channelTransitions, syncTrackTransitions } from '../keys/transitions.js';
import { reconcileBezierJoints } from '../curves/bezier-joints.js';

const cellId = (key) => `${key.uid}:${key.channel}:${key.frame}`;
export const sameKeyTime = (a, b) => Math.abs(a - b) < 1e-8;

// Freeze affected tracks once; every preview and commit uses the original
// selection, never keys already rounded or replaced by a previous preview.
export function captureKeyTimeSelection(clip, selection, uid, from, channel = null) {
  if (!clip) return null;
  const keys = expandAnimationKeySelection(
    selection.filter((key) => key.clipUid === clip.uid),
    clip
  );
  if (!keys.length || !keys.some((key) => matchesAnimationKey(key, uid, from, channel))) return null;
  const sources = new Map(),
    channels = new Map();
  let anchor = Infinity,
    last = -Infinity;
  for (const key of keys) {
    anchor = Math.min(anchor, key.frame);
    last = Math.max(last, key.frame);
    if (!sources.has(key.uid)) {
      sources.set(key.uid, structuredClone(clip.tracks[key.uid]));
      channels.set(key.uid, new Set());
    }
    channels.get(key.uid).add(key.channel);
  }
  return { clip, keys, sources, channels, from, length: clip.length, anchor, last };
}

export function projectKeyTimeTransform(plan, timeAt, { preserveTimes = false, movingWins = false } = {}) {
  const { sources, clip, keys } = plan,
    selected = new Set(keys.map(cellId));
  const destinations = new Map(),
    winners = new Map(),
    tracks = {};
  let changed = false;
  for (const [uid, original] of sources) {
    const track = structuredClone(original);
    for (const channel of ANIMATION_CHANNELS) {
      const source = original[channel] || [];
      if (!plan.channels.get(uid).has(channel)) continue;
      const byFrame = new Map(),
        remap = new Map();
      for (const key of source) {
        const id = cellId({ uid, channel, frame: key.frame }),
          moving = selected.has(id);
        const frame = moving ? timeAt(key.frame) : key.frame;
        remap.set(key.frame, frame);
        destinations.set(id, frame);
        const destination = preserveTimes ? frame : Math.round(frame * 1e8),
          prior = byFrame.get(destination);
        // Translation replaces occupied destinations with the moving keys.
        // Time scaling keeps its existing later-original-key collision rule.
        if (!prior || (movingWins && prior.moving !== moving ? moving : prior.originalFrame <= key.frame))
          byFrame.set(destination, { originalFrame: key.frame, moving, id, key: { ...structuredClone(key), frame } });
      }
      track[channel] = [...byFrame.values()]
        .sort((a, b) => a.key.frame - b.key.frame)
        .map((entry) => {
          winners.set(entry.id, entry.key.frame);
          return entry.key;
        });
      track.transitions ||= {};
      track.transitions[channel] = channelTransitions(original, channel)
        .map((segment) => ({
          ...structuredClone(segment),
          from: remap.get(segment.from) ?? segment.from,
          to: remap.get(segment.to) ?? segment.to
        }))
        .filter((segment) => segment.to > segment.from);
      changed ||=
        track[channel].length !== source.length ||
        track[channel].some((key, index) => !sameKeyTime(key.frame, source[index].frame));
    }
    tracks[uid] = track;
  }
  const projected = { ...clip, length: plan.length, tracks: { ...clip.tracks, ...tracks } };
  for (const uid of sources.keys()) {
    ensureAnimationStart(projected, uid);
    syncTrackTransitions(tracks[uid]);
    if (changed) for (const channel of plan.channels.get(uid)) reconcileBezierJoints(projected, uid, channel);
  }
  const selection = keys
    .filter((key) => winners.has(cellId(key)) || !destinations.has(cellId(key)))
    .map((key) => ({ ...key, frame: winners.get(cellId(key)) ?? key.frame }));
  return { tracks, selection, length: constrainAnimationEnd(projected, plan.length), changed };
}
