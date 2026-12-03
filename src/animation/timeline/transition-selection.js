export const transitionSelectionId = (item) =>
  JSON.stringify([item.clipUid, item.uid, item.channel, item.from, item.to]);
export const transitionCenter = (item) => (item.from + item.to) / 2;

export function selectedAnimationTransitions(state, clip) {
  if (!clip || !state.selectedAnimationTransition) return [];
  // Keep the single-selection anchor compatible with existing callers that
  // clear or replace it directly; an old batch must never revive that selection.
  const primary = transitionSelectionId(state.selectedAnimationTransition);
  const multiple = state.selectedAnimationTransitions || [];
  const selection = multiple.some((item) => transitionSelectionId(item) === primary)
    ? multiple
    : [state.selectedAnimationTransition];
  const valid = new Map(),
    ranges = new Map();
  for (const item of selection) {
    if (item.clipUid !== clip.uid) continue;
    const row = JSON.stringify([item.uid, item.channel]);
    if (!ranges.has(row)) {
      const keys = clip.tracks[item.uid]?.[item.channel] || [];
      ranges.set(
        row,
        new Set(keys.slice(0, -1).map((key, index) => JSON.stringify([key.frame, keys[index + 1].frame])))
      );
    }
    if (ranges.get(row).has(JSON.stringify([item.from, item.to]))) valid.set(transitionSelectionId(item), item);
  }
  return [...valid.values()];
}

export function combineTransitionSelection(previous, incoming, mode = 'replace') {
  const items = new Map(mode === 'replace' ? [] : previous.map((item) => [transitionSelectionId(item), item]));
  for (const item of incoming) {
    const id = transitionSelectionId(item);
    if (mode === 'remove' || (mode === 'toggle' && items.has(id))) items.delete(id);
    else items.set(id, item);
  }
  return [...items.values()];
}

export function timelineTransitionRange(rows, anchor, target, clipUid) {
  const rowIndex = (item) =>
    item ? rows.findIndex((row) => row.node.uid === item.uid && row.channel === item.channel) : -1;
  const start = rowIndex(anchor),
    end = rowIndex(target);
  const middle = transitionCenter(target),
    first = anchor && transitionCenter(anchor);
  if (start < 0 || end < 0 || (start !== end && Math.abs(first - middle) > 1e-8)) return [{ clipUid, ...target }];
  const result = [];
  for (let index = Math.min(start, end); index <= Math.max(start, end); index++) {
    const row = rows[index];
    if (!row.channel) continue;
    for (const segment of row.group.segments[row.channel] || []) {
      const center = transitionCenter(segment);
      if (center < Math.min(first, middle) - 1e-8 || center > Math.max(first, middle) + 1e-8) continue;
      result.push({ clipUid, uid: row.node.uid, channel: row.channel, from: segment.from, to: segment.to });
    }
  }
  return result;
}

export function timelineTransitionsInBox(rows, clipUid, start, end, { centerAt, frameMargin = 0, pixelMargin = 4 }) {
  const from = Math.min(start.frame, end.frame) - frameMargin,
    to = Math.max(start.frame, end.frame) + frameMargin;
  const top = Math.min(start.y, end.y) - pixelMargin,
    bottom = Math.max(start.y, end.y) + pixelMargin;
  const result = [];
  rows.forEach((row, index) => {
    if (!row.channel) return; // Collapsed rows have no selectable transition lines.
    const center = centerAt(row, index);
    if (center < top || center > bottom) return;
    for (const segment of row.group.segments[row.channel] || []) {
      if (segment.to < from || segment.from > to) continue;
      result.push({ clipUid, uid: row.node.uid, channel: row.channel, from: segment.from, to: segment.to });
    }
  });
  return result;
}
