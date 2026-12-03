import { findAnimationKey } from './keyframes.js';
import { insertAnimationKey } from './insert-key.js';
import { setAnimationKey } from '../model.js';
import { setAnimationKeyDifference } from './key-sides.js';

// Split using the original sampled pose before applying the user's offset.
// Compensated easing recipes must never be fitted to the already-moved value.
export function recordAnimationKey(
  clip,
  uid,
  channel,
  frame,
  value,
  { baseline = value, side = 'pre', separate = false, curveOptions } = {}
) {
  if (!findAnimationKey(clip.tracks[uid]?.[channel], frame))
    insertAnimationKey(clip, uid, channel, frame, baseline, curveOptions);
  if (separate) setAnimationKeyDifference(clip, uid, channel, frame, true);
  const key = findAnimationKey(clip.tracks[uid]?.[channel], frame);
  setAnimationKey(clip, uid, channel, frame, value, { ...curveOptions, keySide: key?.pre ? side : 'post' });
}
