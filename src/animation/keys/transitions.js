import { ANIMATION_CHANNELS } from '../channels.js';
import { normalizeEasing } from '../curves/easing.js';
import { selectedAnimationTransitions } from '../timeline/transition-selection.js';
import { simplifyCustomTransition } from '../curves/curve-simplify.js';

// Segment data lives on the track, independently of either endpoint's value.
// Legacy key properties are read only while importing/migrating old projects.
export function legacyTransition(left, right) {
  const type =
    left?.lerpMode === 'step'
      ? 'hold'
      : left?.lerpMode === 'catmullrom' || (right?.lerpMode === 'catmullrom' && !right.pre)
        ? 'catmullrom'
        : left?.lerpMode || 'linear';
  return { type: normalizeEasing(type), args: [] };
}
export function channelTransitions(track, channel) {
  const keys = track?.[channel] || [],
    saved = track?.transitions?.[channel] || [];
  if (keys._transitions === saved && keys._transitionKeyCount === keys.length) return saved;
  const byRange = new Map(saved.map((segment) => [`${segment.from}:${segment.to}`, segment]));
  return keys.slice(0, -1).map((left, index) => {
    const right = keys[index + 1],
      existing = byRange.get(`${left.frame}:${right.frame}`);
    const segment = { ...legacyTransition(left, right), ...existing, from: left.frame, to: right.frame };
    segment.type = normalizeEasing(segment.type);
    segment.args = Array.isArray(segment.args)
      ? segment.args.filter((value) => typeof value === 'string' || Number.isFinite(value))
      : [];
    return segment;
  });
}
export function syncTrackTransitions(track) {
  track.transitions = Object.fromEntries(
    ANIMATION_CHANNELS.map((channel) => [channel, channelTransitions(track, channel)])
  );
  for (const channel of ANIMATION_CHANNELS) {
    const keys = track[channel] || [];
    Object.defineProperty(keys, '_transitions', { value: track.transitions[channel], configurable: true });
    Object.defineProperty(keys, '_transitionKeyCount', { value: keys.length, configurable: true });
    for (const key of keys) delete key.lerpMode;
  }
  return track;
}

// Simplification runs as part of an undoable key insertion, never implicitly
// while loading or sampling a project.
export function simplifyTrackTransitions(track, channel) {
  const keys = track[channel] || [];
  track.transitions ||= {};
  track.transitions[channel] = channelTransitions(track, channel).map((segment, index) =>
    simplifyCustomTransition(segment, keys[index], keys[index + 1])
  );
}
export function selectedTransition(state, clip) {
  const items = selectedAnimationTransitions(state, clip);
  return items.length === 1 ? items[0] : null;
}
export function setTransition(track, channel, from, to, value) {
  const segments = channelTransitions(track, channel),
    segment = segments.find((item) => item.from === from && item.to === to);
  if (!segment) return false;
  Object.assign(segment, value);
  segment.type = normalizeEasing(segment.type);
  if (segment.type !== 'custom') delete segment.curve;
  track.transitions ||= {};
  track.transitions[channel] = segments;
  syncTrackTransitions(track);
  return true;
}
