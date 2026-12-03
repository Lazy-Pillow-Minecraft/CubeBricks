// Transform texel centres and stamp offsets together. Mirroring only a hit
// point leaves even-sized stamps biased by one pixel on the mirrored face.
export function createBrushSymmetryMapping(source, target, permutation = [0, 1, 2, 3]) {
  if (source.some((point) => !point) || target.some((point) => !point)) return null;
  const [p, q, r] = source,
    [a, b, c] = permutation.slice(0, 3).map((index) => target[index]);
  const ux = q[0] - p[0],
    uy = q[1] - p[1],
    vx = r[0] - p[0],
    vy = r[1] - p[1];
  const determinant = ux * vy - uy * vx;
  if (Math.abs(determinant) < 1e-10) return null;
  const m00 = ((b[0] - a[0]) * vy - (c[0] - a[0]) * uy) / determinant;
  const m01 = ((c[0] - a[0]) * ux - (b[0] - a[0]) * vx) / determinant;
  const m10 = ((b[1] - a[1]) * vy - (c[1] - a[1]) * uy) / determinant;
  const m11 = ((c[1] - a[1]) * ux - (b[1] - a[1]) * vx) / determinant;
  const tx = a[0] - m00 * p[0] - m01 * p[1],
    ty = a[1] - m10 * p[0] - m11 * p[1];
  let previousOffsets = null,
    transformedOffsets = null;
  return {
    point(x, y) {
      return [
        Math.round(m00 * (x + 0.5) + m01 * (y + 0.5) + tx - 0.5),
        Math.round(m10 * (x + 0.5) + m11 * (y + 0.5) + ty - 0.5)
      ];
    },
    offsets(offsets) {
      if (previousOffsets !== offsets) {
        previousOffsets = offsets;
        transformedOffsets = offsets.map(([x, y, coverage]) => [
          Math.round(m00 * x + m01 * y),
          Math.round(m10 * x + m11 * y),
          coverage
        ]);
      }
      return transformedOffsets;
    }
  };
}
