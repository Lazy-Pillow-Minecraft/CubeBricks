export const SEGMENT_ICON_SIZE = 16;
export const SEGMENT_ICON_GAP = 24;

// Measurements use the same CSS pixels as the timeline's frame spacing.
export function timelineSegmentAppearance(segment, frameWidth) {
  const midpoint = ((segment.from + segment.to) / 2) * frameWidth;
  const width = Math.max(1, (segment.to - segment.from) * frameWidth - 14);
  return {
    left: midpoint - width / 2,
    width,
    kind: segment.type === 'linear' ? 'linear' : width >= SEGMENT_ICON_GAP + 8 ? 'icon' : 'wave'
  };
}

export function timelineSegmentMask(ranges) {
  if (!ranges.length) return 'none';
  const stops = ['#000 0px'];
  for (const [left, right] of ranges)
    stops.push(`#000 ${left}px`, `transparent ${left}px`, `transparent ${right}px`, `#000 ${right}px`);
  stops.push('#000 100%');
  return `linear-gradient(to right,${stops.join(',')})`;
}
