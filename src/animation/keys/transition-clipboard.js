import { channelTransitions, syncTrackTransitions } from './transitions.js';
import { transitionSelectionId } from '../timeline/transition-selection.js';

function settings(segment) {
  const value = structuredClone(segment);
  delete value.from;
  delete value.to;
  return value;
}
const equal = (a, b) =>
  Object.keys(a).length === Object.keys(b).length &&
  Object.keys(a).every((key) => JSON.stringify(a[key]) === JSON.stringify(b[key]));

// A standalone packet contains one transition's settings, never its endpoint
// times or key values. Keyframe clipboard packets retain their existing logic.
export function copyAnimationTransition(clip, selection) {
  if (!clip || selection.length !== 1 || selection[0].clipUid !== clip.uid) return null;
  const item = selection[0],
    segment = channelTransitions(clip.tracks[item.uid], item.channel).find(
      (segment) => segment.from === item.from && segment.to === item.to
    );
  return segment ? { kind: 'transition', value: settings(segment) } : null;
}

export function planAnimationTransitionPaste(clip, packet, selection) {
  if (!clip || packet?.kind !== 'transition') return [];
  const rows = new Map(),
    result = new Map();
  for (const item of selection) {
    if (item.clipUid !== clip.uid) continue;
    const id = JSON.stringify([item.uid, item.channel]);
    if (!rows.has(id))
      rows.set(
        id,
        new Map(
          channelTransitions(clip.tracks[item.uid], item.channel).map((segment) => [
            JSON.stringify([segment.from, segment.to]),
            segment
          ])
        )
      );
    const segment = rows.get(id).get(JSON.stringify([item.from, item.to]));
    if (segment && !equal(settings(segment), packet.value))
      result.set(transitionSelectionId(item), { ...item, value: structuredClone(packet.value) });
  }
  return [...result.values()];
}

export function pasteAnimationTransitions(clip, plan) {
  const rows = new Map(),
    touched = new Set();
  for (const item of plan) {
    const track = clip.tracks[item.uid];
    if (!track || item.clipUid !== clip.uid) continue;
    const id = JSON.stringify([item.uid, item.channel]);
    if (!rows.has(id)) rows.set(id, { track, channel: item.channel, values: new Map() });
    rows.get(id).values.set(JSON.stringify([item.from, item.to]), item.value);
  }
  for (const { track, channel, values } of rows.values()) {
    track.transitions ||= {};
    track.transitions[channel] = channelTransitions(track, channel).map((segment) => {
      const value = values.get(JSON.stringify([segment.from, segment.to]));
      return value ? { ...structuredClone(value), from: segment.from, to: segment.to } : segment;
    });
    touched.add(track);
  }
  for (const track of touched) syncTrackTransitions(track);
}
