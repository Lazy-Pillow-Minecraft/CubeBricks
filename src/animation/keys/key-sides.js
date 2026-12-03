import { findAnimationKey } from './keyframes.js';

export const keyHasDifference = (key) => Array.isArray(key?.pre);

// Presence of pre, rather than unequal numbers, represents the enabled state.
// An enabled key with equal sides must survive saves and use the split icon.
export function setAnimationKeyDifference(clip, uid, channel, frame, enabled) {
  const key = findAnimationKey(clip?.tracks[uid]?.[channel], frame);
  if (!key || keyHasDifference(key) === enabled) return false;
  if (enabled) {
    key.pre = structuredClone(key.value);
    if (key.uniform) key.uniformPre = true;
    if (key.uniformFactors) key.uniformPreFactors = [...key.uniformFactors];
    if (Array.isArray(key.inactivePost?.value)) {
      key.value = structuredClone(key.inactivePost.value);
      delete key.uniform;
      delete key.uniformFactors;
      if (key.inactivePost.uniform) key.uniform = true;
      if (key.inactivePost.uniformFactors) key.uniformFactors = [...key.inactivePost.uniformFactors];
    }
    delete key.inactivePost;
  } else {
    // The active value becomes Before; retain After as editor-only data so
    // disabling, saving or copying a key does not destroy the other side.
    key.inactivePost = {
      value: structuredClone(key.value),
      ...(key.uniform ? { uniform: true } : {}),
      ...(key.uniformFactors ? { uniformFactors: [...key.uniformFactors] } : {})
    };
    key.value = structuredClone(key.pre);
    delete key.uniform;
    delete key.uniformFactors;
    if (key.uniformPre) key.uniform = true;
    if (key.uniformPreFactors) key.uniformFactors = [...key.uniformPreFactors];
    delete key.pre;
    delete key.uniformPre;
    delete key.uniformPreFactors;
  }
  return true;
}
