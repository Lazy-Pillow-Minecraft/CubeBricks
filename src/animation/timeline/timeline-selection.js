import { expandAnimationKeySelection } from './selection.js';
import { ANIMATION_CHANNELS } from '../channels.js';
import { findAnimationKey } from '../keys/keyframes.js';

export function preferredTimelineChannel(clip, uid, frame, tool) {
  const preferred = { move: 'position', resize: 'scale', rotate: 'rotation' }[tool];
  const available = ANIMATION_CHANNELS.filter((channel) => findAnimationKey(clip?.tracks[uid]?.[channel], frame));
  return available.includes(preferred) ? preferred : available[0] || null;
}

// Keep the first selected cell first, including when an aggregate marker is
// partially deselected after its group expands into separate channels.
export function combineTimelineSelection(previous, incoming, clip, mode = 'replace') {
  const cells = new Map();
  const add = (key) => {
    const id = `${key.uid}:${key.frame}`;
    let cell = cells.get(id);
    if (!cell) cells.set(id, (cell = new Map()));
    if (!key.channel) {
      cell.clear();
      cell.set('all', key);
    } else if (!cell.has('all')) cell.set(key.channel, key);
  };
  const remove = (key) => {
    const cell = cells.get(`${key.uid}:${key.frame}`);
    if (!cell) return;
    if (!key.channel) cell.clear();
    else {
      if (cell.has('all')) {
        const aggregate = cell.get('all');
        cell.clear();
        for (const part of expandAnimationKeySelection([aggregate], clip)) cell.set(part.channel, part);
      }
      cell.delete(key.channel);
    }
  };
  if (mode !== 'replace') previous.forEach(add);
  for (const key of incoming) {
    const cell = cells.get(`${key.uid}:${key.frame}`);
    const selected = cell?.size && (!key.channel || cell.has('all') || cell.has(key.channel));
    if (mode === 'remove' || (mode === 'toggle' && selected)) remove(key);
    else add(key);
  }
  return [...cells.values()].flatMap((cell) => [...cell.values()]);
}

export function timelineKeyRange(rows, anchor, target, clipUid) {
  const rowIndex = (key, other) =>
    rows.findIndex(
      (row) =>
        row.node.uid === key.uid &&
        (!row.channel || row.channel === (key.channel || (key.uid === other.uid && other.channel) || 'scale'))
    );
  const start = anchor ? rowIndex(anchor, target) : -1,
    end = rowIndex(target, anchor || target);
  if (start < 0 || end < 0 || (start !== end && anchor.frame !== target.frame)) return [{ clipUid, ...target }];
  const result = [];
  for (let index = Math.min(start, end); index <= Math.max(start, end); index++) {
    const row = rows[index];
    for (const frame of row.frames) {
      if (frame < Math.min(anchor.frame, target.frame) || frame > Math.max(anchor.frame, target.frame)) continue;
      result.push({ clipUid, uid: row.node.uid, frame, ...(row.channel ? { channel: row.channel } : {}) });
    }
  }
  return result;
}
