import { ANIMATION_CHANNELS } from '../channels.js';
import { channelTransitions } from '../keys/transitions.js';
import { keyHasDifference } from '../keys/key-sides.js';

export const TIMELINE_ROW_HEIGHT = 32;
export const TIMELINE_RULER_HEIGHT = TIMELINE_ROW_HEIGHT;
export const keyHasMolang = (key) =>
  [...(key?.value || []), ...(key?.pre || [])].some(
    (value) => typeof value === 'string' && value.trim() && !Number.isFinite(Number(value))
  );

// Frame indexes change with animation data; selection only changes row layout.
// Keep these separate so expanding one group never rescans every keyframe.
export function indexTimelineGroups(groups, clip) {
  return groups.map(({ node }) => {
    const channels = Object.fromEntries(
      ANIMATION_CHANNELS.map((channel) => [channel, (clip?.tracks[node.uid]?.[channel] || []).map((key) => key.frame)])
    );
    const segments = Object.fromEntries(
      ANIMATION_CHANNELS.map((channel) => [channel, channelTransitions(clip?.tracks[node.uid], channel)])
    );
    const molang = Object.fromEntries(
      ANIMATION_CHANNELS.map((channel) => [
        channel,
        new Set((clip?.tracks[node.uid]?.[channel] || []).filter(keyHasMolang).map((key) => key.frame))
      ])
    );
    molang.all = new Set(ANIMATION_CHANNELS.flatMap((channel) => [...molang[channel]]));
    const difference = Object.fromEntries(
      ANIMATION_CHANNELS.map((channel) => [
        channel,
        new Set((clip?.tracks[node.uid]?.[channel] || []).filter(keyHasDifference).map((key) => key.frame))
      ])
    );
    difference.all = new Set(ANIMATION_CHANNELS.flatMap((channel) => [...difference[channel]]));
    return {
      node,
      channels,
      segments,
      molang,
      difference,
      frames: [...new Set(ANIMATION_CHANNELS.flatMap((channel) => channels[channel]))].sort((a, b) => a - b)
    };
  });
}

export function layoutTimelineGroups(groups, selected = new Set(), expandAll = false) {
  const labels = [],
    rows = [];
  for (const group of groups) {
    const active = selected.has(group.node.uid),
      expanded = expandAll || active,
      first = rows.length;
    const channels = expanded ? ANIMATION_CHANNELS : [null];
    const label = { ...group, active, expanded, first, count: channels.length, alternate: labels.length % 2 === 1 };
    labels.push(label);
    for (const channel of channels)
      rows.push({
        id: `${group.node.uid}:${channel || 'all'}`,
        group: label,
        node: group.node,
        channel,
        frames: channel ? group.channels[channel] : group.frames
      });
  }
  return { labels, rows };
}
