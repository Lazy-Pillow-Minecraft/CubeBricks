const offsetCache = new Map();

// Painting and its preview use the same discrete stamp, including the positive
// half-pixel bias of even diameters and partially covered antialiasing pixels.
export function brushPixelOffsets(size, shape = 'square', antialias = false) {
  const diameter = Math.max(1, Math.min(64, Math.round(size) || 1));
  const key = `${diameter}:${shape}:${antialias ? 1 : 0}`;
  if (offsetCache.has(key)) return offsetCache.get(key);
  const offsets = [],
    center = (diameter - 1) / 2,
    radius = diameter / 2;
  for (let y = 0; y < diameter; y++)
    for (let x = 0; x < diameter; x++) {
      let coverage = 1;
      if (shape === 'circle' && diameter > 1) {
        if (antialias) {
          let inside = 0;
          for (let sy = 0; sy < 4; sy++)
            for (let sx = 0; sx < 4; sx++)
              if (Math.hypot(x - center + (sx + 0.5) / 4 - 0.5, y - center + (sy + 0.5) / 4 - 0.5) <= radius) inside++;
          coverage = inside / 16;
          if (!coverage) continue;
        } else if (Math.hypot(x - center, y - center) > radius) continue;
      }
      offsets.push([x - Math.floor(center), y - Math.floor(center), coverage]);
    }
  offsetCache.set(key, offsets);
  return offsets;
}

export function brushFootprintPixels(
  point,
  offsets,
  { width, height, clip = null, wrap = false, mapping = null, allows = () => true }
) {
  const result = new Set(),
    center = mapping ? mapping.point(...point) : point;
  const footprint = mapping ? mapping.offsets(offsets) : offsets;
  for (const [dx, dy] of footprint) {
    let x = center[0] + dx,
      y = center[1] + dy;
    if (!wrap && clip && (x < clip.minU || y < clip.minV || x >= clip.maxU || y >= clip.maxV)) continue;
    if (wrap) {
      x = ((x % width) + width) % width;
      y = ((y % height) + height) % height;
    }
    if (x >= 0 && y >= 0 && x < width && y < height && allows(x, y)) result.add(y * width + x);
  }
  return result;
}

export function pixelBoundarySegments(pixels, width) {
  const result = [];
  for (const index of pixels) {
    const x = index % width,
      y = Math.floor(index / width);
    if (!y || !pixels.has(index - width))
      result.push([
        [x, y],
        [x + 1, y]
      ]);
    if (x === width - 1 || !pixels.has(index + 1))
      result.push([
        [x + 1, y],
        [x + 1, y + 1]
      ]);
    if (!pixels.has(index + width))
      result.push([
        [x + 1, y + 1],
        [x, y + 1]
      ]);
    if (!x || !pixels.has(index - 1))
      result.push([
        [x, y + 1],
        [x, y]
      ]);
  }
  return result;
}

// Affine UV-to-world projection also works for rotated UVs and unwrapped tile
// coordinates. Clip to the actual face before drawing a partial border texel.
export function facePixelFrame(uv, points, faceNormal = null) {
  if (uv.some((point) => !point) || points?.length !== 4) return null;
  const [p, q, r] = uv,
    ux = q[0] - p[0],
    uy = q[1] - p[1],
    vx = r[0] - p[0],
    vy = r[1] - p[1];
  const determinant = ux * vy - uy * vx;
  if (Math.abs(determinant) < 1e-10) return null;
  const normal = [0, 0, 0],
    first = points[2].map((v, i) => v - points[0][i]),
    second = points[1].map((v, i) => v - points[0][i]);
  for (let i = 0; i < 3; i++)
    normal[i] = first[(i + 1) % 3] * second[(i + 2) % 3] - first[(i + 2) % 3] * second[(i + 1) % 3];
  if (faceNormal && normal.reduce((sum, n, i) => sum + n * faceNormal[i], 0) < 0)
    for (let i = 0; i < 3; i++) normal[i] = -normal[i];
  const nudge = 1e-5 / Math.max(1e-10, Math.hypot(...normal));
  return {
    normal: normal.map((value) => (value * nudge) / 1e-5),
    minU: Math.min(...uv.map((p) => p[0])),
    maxU: Math.max(...uv.map((p) => p[0])),
    minV: Math.min(...uv.map((p) => p[1])),
    maxV: Math.max(...uv.map((p) => p[1])),
    point(x, y, lift = true) {
      const u = ((x - p[0]) * vy - (y - p[1]) * vx) / determinant;
      const v = ((y - p[1]) * ux - (x - p[0]) * uy) / determinant;
      return points[0].map(
        (value, axis) =>
          value + u * (points[1][axis] - value) + v * (points[2][axis] - value) + (lift ? normal[axis] * nudge : 0)
      );
    }
  };
}

export function brushPreviewLine(start, end, normal) {
  return { start, end, color: [1, 1, 1, 1], width: 2, normal };
}

export function footprintWorldLines(pixels, width, frame) {
  return pixelBoundarySegments(pixels, width).flatMap(([a, b]) => {
    const clip = (p) => [
      Math.max(frame.minU, Math.min(frame.maxU, p[0])),
      Math.max(frame.minV, Math.min(frame.maxV, p[1]))
    ];
    a = clip(a);
    b = clip(b);
    return a[0] === b[0] && a[1] === b[1] ? [] : [brushPreviewLine(frame.point(...a), frame.point(...b), frame.normal)];
  });
}
