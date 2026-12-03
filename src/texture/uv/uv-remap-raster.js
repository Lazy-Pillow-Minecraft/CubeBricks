// File validation and inverse nearest-neighbour sampling shared by the batch
// tool and tests. No canvas/GPU dependencies and no writes to the source image.
export function parseUvRemap(value) {
  let record;
  try {
    record = typeof value === 'string' ? JSON.parse(value) : value;
  } catch {
    throw Error('ui.uv-remap-invalid');
  }
  if (
    record?.format !== 'cubebricks-uv-remap' ||
    record.version !== 1 ||
    !['sourceTextures', 'targetTextures', 'changes', 'added', 'removed'].every((key) => Array.isArray(record[key]))
  )
    throw Error('ui.uv-remap-invalid');
  if (record.unchanged !== undefined && !Array.isArray(record.unchanged)) throw Error('ui.uv-remap-invalid');
  if (record.changes.length + record.added.length + record.removed.length + (record.unchanged?.length || 0) > 2000000)
    throw Error('ui.uv-remap-invalid');
  for (const texture of [...record.sourceTextures, ...record.targetTextures])
    if (
      !texture ||
      typeof texture.uid !== 'string' ||
      !Number.isFinite(texture.width) ||
      !Number.isFinite(texture.height) ||
      texture.width <= 0 ||
      texture.height <= 0 ||
      texture.width > 65536 ||
      texture.height > 65536 ||
      ['pixelWidth', 'pixelHeight'].some(
        (key) =>
          texture[key] !== undefined && (!Number.isInteger(texture[key]) || texture[key] <= 0 || texture[key] > 65536)
      )
    )
      throw Error('ui.uv-remap-invalid');
  for (const face of [
    ...[...record.changes, ...(record.unchanged || [])].flatMap((change) => [change?.before, change?.after]),
    ...record.added.map((entry) => entry?.after),
    ...record.removed.map((entry) => entry?.before)
  ]) {
    if (
      !face ||
      face.slots?.length !== 4 ||
      face.slots.some(
        (point) =>
          !Array.isArray(point) || point.length !== 2 || !point.every((n) => Number.isFinite(n) && Math.abs(n) <= 1e9)
      )
    )
      throw Error('ui.uv-remap-invalid');
  }
  return record;
}

export function uvRemapTargets(record, sourceUid) {
  const ids = new Set(
    record.changes
      .filter((entry) => sourceUid == null || entry.before.textureUid === sourceUid)
      .map((entry) => entry.after.textureUid)
  );
  return record.targetTextures.filter((texture) => ids.has(texture.uid));
}

export function uvRemapSources(record) {
  const targets = new Set(uvRemapTargets(record).map((texture) => texture.uid));
  const ids = new Set(
    [...record.changes, ...(record.unchanged || [])]
      .filter((entry) => targets.has(entry.after.textureUid))
      .map((entry) => entry.before.textureUid)
  );
  return record.sourceTextures.filter((texture) => ids.has(texture.uid));
}

// Each source group is a list of variants. A short group repeats its last
// input; this also makes one shared base texture usable by every variant.
export function uvRemapBatches(groups) {
  if (!groups.length || groups.some((group) => !group.length)) return [];
  return Array.from({ length: Math.max(...groups.map((group) => group.length)) }, (_, index) =>
    groups.map((group) => group[Math.min(index, group.length - 1)])
  );
}

export function remapUvPixels(record, sourceUid, source, targetUid, destination) {
  const sourceTexture = record.sourceTextures.find((texture) => texture.uid === sourceUid);
  const targetTexture = record.targetTextures.find((texture) => texture.uid === targetUid);
  if (!sourceTexture || !targetTexture) throw Error('ui.uv-remap-invalid');
  for (const { before, after } of [...record.changes, ...(record.unchanged || [])]) {
    if (before.textureUid !== sourceUid || after.textureUid !== targetUid) continue;
    const [p, q, r] = after.slots,
      ux = q[0] - p[0],
      uy = q[1] - p[1],
      vx = r[0] - p[0],
      vy = r[1] - p[1];
    const determinant = ux * vy - uy * vx;
    if (Math.abs(determinant) < 1e-12) continue;
    const scaleX = destination.width / targetTexture.width,
      scaleY = destination.height / targetTexture.height;
    const left = Math.max(0, Math.floor(Math.min(...after.slots.map((point) => point[0])) * scaleX));
    const top = Math.max(0, Math.floor(Math.min(...after.slots.map((point) => point[1])) * scaleY));
    const right = Math.min(destination.width, Math.ceil(Math.max(...after.slots.map((point) => point[0])) * scaleX));
    const bottom = Math.min(destination.height, Math.ceil(Math.max(...after.slots.map((point) => point[1])) * scaleY));
    const [a, b, c] = before.slots;
    for (let y = top; y < bottom; y++)
      for (let x = left; x < right; x++) {
        const px = (x + 0.5) / scaleX - p[0],
          py = (y + 0.5) / scaleY - p[1];
        const u = (px * vy - py * vx) / determinant,
          v = (py * ux - px * uy) / determinant;
        if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
        let sx = Math.floor(
          ((a[0] + (b[0] - a[0]) * u + (c[0] - a[0]) * v) * source.width) /
            (before.tiled ? sourceTexture.pixelWidth || sourceTexture.width : sourceTexture.width)
        );
        let sy = Math.floor(
          ((a[1] + (b[1] - a[1]) * u + (c[1] - a[1]) * v) * source.height) /
            (before.tiled ? sourceTexture.pixelHeight || sourceTexture.height : sourceTexture.height)
        );
        if (before.tiled) {
          sx = ((sx % source.width) + source.width) % source.width;
          sy = ((sy % source.height) + source.height) % source.height;
        }
        if (sx < 0 || sy < 0 || sx >= source.width || sy >= source.height) continue;
        const from = (sy * source.width + sx) * 4,
          to = (y * destination.width + x) * 4;
        for (let channel = 0; channel < 4; channel++) destination.data[to + channel] = source.data[from + channel];
      }
  }
  return destination;
}
