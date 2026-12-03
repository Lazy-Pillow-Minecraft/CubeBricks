import { captureKeyTimeSelection, projectKeyTimeTransform, sameKeyTime } from './key-time-transform.js';

export function captureKeyTimeMove(clip, selection, uid, from, channel = null) {
  const plan = captureKeyTimeSelection(clip, selection, uid, from, channel);
  return plan?.keys.length > 1 ? plan : null;
}

export function projectKeyTimeMove(plan, target, clampToEnd = false) {
  let delta = Number.isFinite(target) ? target - plan.from : 0;
  delta = Math.max(-plan.anchor, Math.min(delta, clampToEnd ? plan.length - plan.last : Infinity));
  if (sameKeyTime(delta, 0)) delta = 0;
  return {
    ...projectKeyTimeTransform(plan, (frame) => frame + delta, { preserveTimes: delta === 0, movingWins: true }),
    delta
  };
}
