import { ANIMATION_CHANNELS } from '../channels.js';
import { findAnimationKey } from '../keys/keyframes.js';

export const animationKeyChannels = (key) =>
  ANIMATION_CHANNELS.includes(key.channel) ? [key.channel] : ANIMATION_CHANNELS;

export function matchesAnimationKey(key, uid, frame, channel = null) {
  return key.uid === uid && key.frame === frame && (!channel || !key.channel || key.channel === channel);
}

export function expandAnimationKeySelection(keys, clip) {
  const result = new Map();
  for (const key of keys)
    for (const channel of animationKeyChannels(key)) {
      if (!findAnimationKey(clip.tracks[key.uid]?.[channel], key.frame)) continue;
      result.set(`${key.uid}:${key.frame}:${channel}`, { ...key, channel });
    }
  return [...result.values()];
}

// Key selection belongs to a clip and is independent of the playback cursor.
export function selectedAnimationKeys(state, clip) {
  if (!clip) return [];
  const seen = new Set();
  return (state.selectedAnimationKeys || [])
    .filter(
      (key) =>
        key.clipUid === clip.uid &&
        state.project.getNode(key.uid)?.type === 'group' &&
        (!key.channel || ANIMATION_CHANNELS.includes(key.channel)) &&
        animationKeyChannels(key).some((channel) => findAnimationKey(clip.tracks[key.uid]?.[channel], key.frame))
    )
    .filter((key) => {
      const id = `${key.uid}:${key.frame}:${key.channel || 'all'}`;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
}
