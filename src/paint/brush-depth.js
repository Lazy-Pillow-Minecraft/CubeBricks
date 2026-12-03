// Share the edge-wrapping stamp between painting and its read-only footprint.
export function* brushDepthPixels(centerX, centerY, offsets, edge, depth) {
  const sx = edge.sourceEnd[0] - edge.sourceStart[0],
    sy = edge.sourceEnd[1] - edge.sourceStart[1];
  const lengthSquared = sx * sx + sy * sy;
  if (lengthSquared < 1e-8) return;
  const tx = edge.targetEnd[0] - edge.targetStart[0],
    ty = edge.targetEnd[1] - edge.targetStart[1];
  for (const [dx, dy, coverage] of offsets) {
    const x = centerX + dx + 0.5,
      y = centerY + dy + 0.5;
    const raw = ((x - edge.sourceStart[0]) * sx + (y - edge.sourceStart[1]) * sy) / lengthSquared;
    if (raw < -0.02 || raw > 1.02) continue;
    const ratio = Math.max(0, Math.min(1, raw));
    const closest = [edge.sourceStart[0] + sx * ratio, edge.sourceStart[1] + sy * ratio];
    if (Math.hypot(x - closest[0], y - closest[1]) > 0.8) continue;
    for (let layer = 0; layer < depth; layer++)
      yield [
        Math.floor(edge.targetStart[0] + tx * ratio + edge.inward[0] * (layer + 0.5)),
        Math.floor(edge.targetStart[1] + ty * ratio + edge.inward[1] * (layer + 0.5)),
        coverage
      ];
  }
}
