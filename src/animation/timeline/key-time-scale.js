import { captureKeyTimeSelection, projectKeyTimeTransform, sameKeyTime as close } from './key-time-transform.js';

// Freeze source times and track data once. Every preview and the final commit
// are derived from this baseline, never from rounded intermediate previews.
export function captureKeyTimeScale(clip, selection, uid, from, channel = null) {
  const plan = captureKeyTimeSelection(clip, selection, uid, from, channel);
  return plan && from > plan.anchor + 1e-8 ? plan : null;
}

export function projectKeyTimeScale(plan, target, clampToEnd = false) {
  const { anchor, from, last } = plan;
  target = Math.max(anchor, Number.isFinite(target) ? target : from);
  let ratio = (target - anchor) / (from - anchor);
  if (clampToEnd) ratio = Math.min(ratio, (plan.length - anchor) / (last - anchor));
  const handleFrame = clampToEnd ? Math.min(target, anchor + (from - anchor) * ratio) : target;
  const projected = projectKeyTimeTransform(
    plan,
    (time) => {
      let frame =
        close(time, anchor) || close(ratio, 1)
          ? time
          : close(time, from)
            ? handleFrame
            : Math.max(anchor, Math.round(anchor + (time - anchor) * ratio));
      if (clampToEnd) frame = Math.min(plan.length, frame);
      return frame;
    },
    { preserveTimes: close(ratio, 1) }
  );
  return { ...projected, ratio };
}
