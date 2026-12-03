const EDGES = [
  [0, 1],
  [1, 3],
  [3, 2],
  [2, 0]
];
const mix = (a, b, t) => a.map((n, axis) => n + (b[axis] - n) * t);
const clamp = (n) => Math.max(0, Math.min(1, n));

// Clockwise from top-left: red, yellow, blue, green. This is one global
// bilinear color field per OLD texture, never one gradient per face or a new
// gradient over the destination atlas. Thus moving a face moves its colors.
export function uvGradientColor([u, v]) {
  u = clamp(u);
  v = clamp(v);
  return [255 * (1 - v), 255 * (u * (1 - v) + (1 - u) * v), 255 * u * v].map(Math.round);
}

export function uvRemapPreviewLayout(record) {
  const sources = new Map(
    record.sourceTextures.map((texture) => [texture.uid, { texture, side: 'before', mappings: [] }])
  );
  const targets = new Map(
    record.targetTextures.map((texture) => [texture.uid, { texture, side: 'after', mappings: [] }])
  );
  const transfers = [...record.changes, ...(record.unchanged || [])];
  for (const mapping of [...transfers, ...record.removed])
    sources.get(mapping.before?.textureUid)?.mappings.push(mapping);
  for (const mapping of [...transfers, ...record.added]) targets.get(mapping.after?.textureUid)?.mappings.push(mapping);
  return {
    before: [...sources.values()].filter((view) => view.mappings.length),
    after: [...targets.values()].filter((view) => view.mappings.length),
    sources
  };
}

function normalizedSlots(face, texture) {
  const width = face.tiled ? texture.pixelWidth || texture.width : texture.width;
  const height = face.tiled ? texture.pixelHeight || texture.height : texture.height;
  return face.slots.map(([u, v]) => [u / width, v / height]);
}

function clipLine(a, b) {
  let first = 0,
    last = 1;
  for (let axis = 0; axis < 2; axis++) {
    const delta = b[axis] - a[axis];
    if (Math.abs(delta) < 1e-12) {
      if (a[axis] < 0 || a[axis] > 1) return null;
      continue;
    }
    const near = -a[axis] / delta,
      far = (1 - a[axis]) / delta;
    first = Math.max(first, Math.min(near, far));
    last = Math.min(last, Math.max(near, far));
    if (first > last) return null;
  }
  return [first, last];
}

function edgeBreaks(domains) {
  const values = new Set([0, 1]);
  for (const [a, b, wrap] of domains) {
    if (!wrap) continue;
    for (let axis = 0; axis < 2; axis++) {
      const low = Math.min(a[axis], b[axis]),
        high = Math.max(a[axis], b[axis]);
      // Extremely dense tiling cannot resolve more repeats than the preview's
      // pixels. Bound preview work independently of the file's UV extents.
      if (high - low > 128 || values.size > 256) return Array.from({ length: 129 }, (_, i) => i / 128);
      for (let boundary = Math.floor(low) + 1; boundary < high; boundary++)
        values.add((boundary - a[axis]) / (b[axis] - a[axis]));
    }
  }
  return [...values].sort((a, b) => a - b);
}

function wrapPeriod(point, a, b, center) {
  return point.map((n, axis) => {
    let period = Math.floor(n);
    // A boundary belongs to the tile on the face's interior side. In
    // particular, a full texture's bottom/right edges must keep V/U=1,
    // rather than jumping to the top/left colors just because 1 wraps to 0.
    if (Math.abs(a[axis] - b[axis]) < 1e-12 && Math.abs(n - Math.round(n)) < 1e-10 && center[axis] < n) period--;
    return period;
  });
}

// Emit bounded, seam-split line segments. Source coordinates accompany each
// destination segment, so mirrors and quarter turns carry the original color
// in the same direction. Added faces have no invented source coordinates.
export function* uvPreviewSegments(face, texture, sourceFace = face, sourceTexture = texture) {
  const geometry = normalizedSlots(face, texture);
  const source = sourceFace && sourceTexture ? normalizedSlots(sourceFace, sourceTexture) : null;
  if (![...geometry, ...(source || [])].flat().every(Number.isFinite)) return;
  const center = [0, 1].map((axis) => geometry.reduce((sum, point) => sum + point[axis], 0) / 4);
  const sourceCenter = source && [0, 1].map((axis) => source.reduce((sum, point) => sum + point[axis], 0) / 4);
  for (const [i, j] of EDGES) {
    const a = geometry[i],
      b = geometry[j],
      c = source?.[i],
      d = source?.[j];
    const breaks = edgeBreaks([[a, b, face.tiled], ...(source ? [[c, d, sourceFace.tiled]] : [])]);
    for (let index = 1; index < breaks.length; index++) {
      const first = breaks[index - 1],
        last = breaks[index],
        middle = (first + last) / 2;
      const geoPeriod = face.tiled ? wrapPeriod(mix(a, b, middle), a, b, center) : [0, 0];
      const colorPeriod = sourceFace?.tiled && source ? wrapPeriod(mix(c, d, middle), c, d, sourceCenter) : [0, 0];
      let start = mix(a, b, first).map((n, axis) => n - geoPeriod[axis]);
      let end = mix(a, b, last).map((n, axis) => n - geoPeriod[axis]);
      const range = clipLine(start, end);
      if (!range) continue;
      const t0 = first + (last - first) * range[0],
        t1 = first + (last - first) * range[1];
      [start, end] = [mix(start, end, range[0]), mix(start, end, range[1])];
      if (Math.hypot(end[0] - start[0], end[1] - start[1]) < 1e-10) continue;
      yield {
        start,
        end,
        sourceStart: source ? mix(c, d, t0).map((n, axis) => n - colorPeriod[axis]) : null,
        sourceEnd: source ? mix(c, d, t1).map((n, axis) => n - colorPeriod[axis]) : null
      };
    }
  }
}
