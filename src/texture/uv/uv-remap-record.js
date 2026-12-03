import { getBlockbenchBoxUv, createBlockbenchFaceUvSlots, isCubeFaceCulled } from '../../common/core/geometry-utils.js';
import { faceTilingValues } from '../../common/core/face-tiling.js';

const FACES = ['north', 'east', 'south', 'west', 'up', 'down'];
export const isUvRemapOperation = (id) =>
  id === 'core.texture.generate' ||
  id === 'core.texture.resize' ||
  (id.startsWith('core.uv.') && id !== 'core.uv.tiling');

function rasterSize(asset, fallback) {
  // PNG IHDR is within the first 44 base64 characters. Do not decode or copy
  // the entire texture merely to capture a UV edit's coordinate system.
  if (asset.source?.startsWith('data:image/png;base64,'))
    try {
      const bytes = atob(asset.source.slice('data:image/png;base64,'.length, 'data:image/png;base64,'.length + 44));
      const read = (offset) => [0, 1, 2, 3].reduce((value, index) => value * 256 + bytes.charCodeAt(offset + index), 0);
      const size = [read(16), read(20)];
      if (size.every((n) => Number.isInteger(n) && n > 0 && n <= 65536)) return size;
    } catch {
      /* Non-PNG sources use their declared raster/UV dimensions. */
    }
  return [asset.width || fallback[0], asset.height || fallback[1]];
}

// Capture only UV data, never raster sources, layers, geometry or transforms.
// Called at UV edit boundaries; paint and camera frames do not visit the model.
export function captureUvLayout(project, assets) {
  const references = new Map();
  const textures = assets.map((asset, index) => {
    const uid = asset._uid || asset.uuid || asset.id;
    for (const key of [uid, asset.uuid, asset.id, String(index), asset.name])
      if (key != null && !references.has(String(key))) references.set(String(key), asset);
    const width = asset.uvWidth || project.textureSize[0],
      height = asset.uvHeight || project.textureSize[1];
    const [pixelWidth, pixelHeight] = rasterSize(asset, [width, height]);
    return { uid, name: asset.name || `${uid}.png`, width, height, pixelWidth, pixelHeight };
  });
  const faces = new Map();
  for (const owner of project.elements) {
    if (owner.subdivisionOwnerUid) continue;
    const cubes = owner.type === 'cube' ? [owner] : typeof owner.toCubes === 'function' ? owner.toCubes() : [];
    cubes.forEach((cube, index) => {
      for (const faceName of FACES) {
        const face = cube.faces?.[faceName];
        if (isCubeFaceCulled(face)) continue;
        const asset = face?.texture == null ? null : references.get(String(face.texture).replace(/^#/, ''));
        const tiled = asset?.mode === 'tiled';
        const uv = cube.uvMode !== 'box' && face?.uv?.length >= 4 ? [...face.uv] : getBlockbenchBoxUv(cube, faceName);
        const tile = tiled && faceTilingValues(face);
        const slots = tile
          ? [
              [tile[0], tile[1]],
              [tile[0] + tile[2], tile[1]],
              [tile[0], tile[1] + tile[3]],
              [tile[0] + tile[2], tile[1] + tile[3]]
            ]
          : uv && createBlockbenchFaceUvSlots(uv, face?.rotation || 0);
        if (!slots || !slots.flat().every(Number.isFinite)) continue;
        const key = `${owner.uid}:${owner.type === 'cube' ? 'cube' : index}:${faceName}`;
        faces.set(key, {
          key,
          ownerUid: owner.uid,
          cubeUid: owner.type === 'cube' ? cube.uid : null,
          cubeIndex: index,
          faceName,
          textureUid: asset?._uid || asset?.uuid || asset?.id || null,
          uvMode: cube.uvMode || 'box',
          uv: uv ? [...uv] : null,
          rotation: face?.rotation || 0,
          tiled,
          slots: slots.map((point) => [...point])
        });
      }
    });
  }
  return { projectUuid: project.projectUuid, projectName: project.name, textures, faces };
}

export function compareUvLayouts(before, after, { operationId = 'core.texture.generate' } = {}) {
  const changes = [],
    added = [],
    removed = [],
    unchanged = [];
  for (const [key, next] of after.faces) {
    const previous = before.faces.get(key);
    if (JSON.stringify(previous) === JSON.stringify(next)) {
      if (previous.textureUid) unchanged.push({ key, before: previous, after: next });
      continue;
    }
    if (!previous?.textureUid) added.push({ key, after: next });
    else changes.push({ key, before: previous, after: next });
  }
  for (const [key, previous] of before.faces) if (!after.faces.has(key)) removed.push({ key, before: previous });
  // Ordinary single-face editing is not a batch rearrangement. Template
  // generation is always its own record, including a completely new layout.
  if (
    (!changes.length && !added.length && !removed.length) ||
    (operationId !== 'core.texture.generate' && changes.length + added.length + removed.length < 2)
  )
    return null;
  return {
    format: 'cubebricks-uv-remap',
    version: 1,
    projectUuid: after.projectUuid,
    projectName: after.projectName,
    operationId,
    createdAt: new Date().toISOString(),
    sourceTextures: before.textures,
    targetTextures: after.textures.filter((texture) =>
      [...after.faces.values()].some((face) => face.textureUid === texture.uid)
    ),
    changes,
    added,
    removed,
    unchanged
  };
}
