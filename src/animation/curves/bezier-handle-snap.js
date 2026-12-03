// Snap displayed directions, so horizontal/chord/reflected-chord remain exact
// even when the chart's horizontal and vertical scales differ.
export function snapBezierHandle(anchor, opposite, point) {
  const dx = point[0] - anchor[0],
    dy = point[1] - anchor[1],
    length = Math.hypot(dx, dy);
  const chord = [opposite[0] - anchor[0], opposite[1] - anchor[1]],
    chordLength = Math.hypot(...chord);
  if (!length || !chordLength) return point;
  const directions = [
    [Math.sign(chord[0]) || 1, 0],
    [chord[0] / chordLength, chord[1] / chordLength],
    [chord[0] / chordLength, -chord[1] / chordLength]
  ];
  let best = directions[0],
    score = -Infinity;
  for (const direction of directions) {
    const alignment = dx * direction[0] + dy * direction[1];
    if (alignment > score) {
      best = direction;
      score = alignment;
    }
  }
  return [anchor[0] + best[0] * length, anchor[1] + best[1] * length];
}
