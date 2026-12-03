import { ANIMATION_CHANNELS, moveAnimationKey } from '../model.js';
import { indexTimelineGroups } from './timeline-layout.js';

// Project only the dragged track. Use the commit rules for crossing keys,
// replacing a destination and restoring frame zero, without touching history
// or the source track's cached transitions and key objects.
export function previewTimelineKeyMove(clip, uid, from, to, channel = null) {
  const source = clip?.tracks[uid];
  if (!source) return null;
  const track = {
    ...source,
    ...Object.fromEntries(ANIMATION_CHANNELS.map((name) => [name, (source[name] || []).map((key) => ({ ...key }))])),
    transitions: Object.fromEntries(
      ANIMATION_CHANNELS.map((name) => [name, (source.transitions?.[name] || []).map((segment) => ({ ...segment }))])
    )
  };
  const projected = { ...clip, tracks: { [uid]: track } };
  moveAnimationKey(projected, uid, from, to, false, channel);
  return indexTimelineGroups([{ node: { uid } }], projected)[0];
}
