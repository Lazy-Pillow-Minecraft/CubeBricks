function squareHull(a, b, radius) {
  const points = [a, b]
    .flatMap(([x, y]) => [
      [x - radius, y - radius],
      [x + radius, y - radius],
      [x - radius, y + radius],
      [x + radius, y + radius]
    ])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const half = (sequence) => {
    const result = [];
    for (const p of sequence) {
      while (result.length > 1 && cross(result.at(-2), result.at(-1), p) <= 0) result.pop();
      result.push(p);
    }
    return result.slice(0, -1);
  };
  const hull = [...half(points), ...half([...points].reverse())];
  return hull.map((p, i) => {
    const q = hull[(i + 1) % hull.length],
      nx = p[1] - q[1],
      ny = q[0] - p[0];
    return { nx, ny, limit: nx * p[0] + ny * p[1], margin: (Math.abs(nx) + Math.abs(ny)) / 2 };
  });
}

// Rasterize one complete swept brush, not overlapping antialiased dabs. Rows
// retain compact 0..16 sample counts; memory follows line length * thickness,
// rather than the potentially huge bounding rectangle of a diagonal line.
export function rasterBrushLine(from, to, { size = 1, shape = 'square', aa = false } = {}) {
  const diameter = Math.max(1, Math.min(64, Math.round(size) || 1)),
    radius = diameter / 2;
  const bias = diameter % 2 ? 0 : 0.5;
  const a = from.map((n) => n + 0.5 + bias),
    b = to.map((n) => n + 0.5 + bias);
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    lengthSquared = dx * dx + dy * dy;
  const circle = shape === 'circle' && diameter > 1,
    edges = circle ? null : squareHull(a, b, radius);
  const distance = (x, y) => {
    const t = lengthSquared ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / lengthSquared)) : 0;
    return Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t);
  };
  const inside = (x, y) =>
    circle ? distance(x, y) <= radius : edges.every((edge) => edge.nx * x + edge.ny * y > edge.limit + 1e-10);
  const rows = [];
  const minY = Math.floor(Math.min(a[1], b[1]) - radius),
    maxY = Math.ceil(Math.max(a[1], b[1]) + radius);
  for (let y = minY; y < maxY; y++) {
    let lo = 0,
      hi = 1;
    if (dy) {
      const t0 = (y - radius - a[1]) / dy,
        t1 = (y + 1 + radius - a[1]) / dy;
      lo = Math.max(0, Math.min(t0, t1));
      hi = Math.min(1, Math.max(t0, t1));
      if (lo > hi) continue;
    }
    const left = Math.floor(Math.min(a[0] + dx * lo, a[0] + dx * hi) - radius);
    const right = Math.ceil(Math.max(a[0] + dx * lo, a[0] + dx * hi) + radius);
    const coverage = new Uint8Array(right - left);
    let touched = false;
    for (let x = left; x < right; x++) {
      let count = 0;
      if (!aa) count = inside(x + 0.5, y + 0.5) ? 16 : 0;
      else {
        // Only boundary pixels need supersampling. Fully covered interiors
        // are exact, regardless of brush radius or the length of the line.
        const d = circle ? distance(x + 0.5, y + 0.5) : null;
        const signed = edges?.map((edge) => edge.nx * (x + 0.5) + edge.ny * (y + 0.5) - edge.limit);
        const full = circle ? d < radius - Math.SQRT1_2 : signed.every((d, i) => d >= edges[i].margin - 1e-10);
        const empty = circle ? d > radius + Math.SQRT1_2 : signed.some((d, i) => d < -edges[i].margin);
        if (full) count = 16;
        else if (!empty)
          for (let sy = 0; sy < 4; sy++)
            for (let sx = 0; sx < 4; sx++) if (inside(x + (sx + 0.5) / 4, y + (sy + 0.5) / 4)) count++;
      }
      coverage[x - left] = count;
      touched ||= count > 0;
    }
    if (touched) rows.push({ x: left, y, coverage });
  }
  return rows;
}

export function* brushLinePixels(rows) {
  for (const row of rows)
    for (let index = 0; index < row.coverage.length; index++)
      if (row.coverage[index]) yield [row.x + index, row.y, row.coverage[index] / 16];
}
