import { getBlockbenchBoxUv, isCubeFaceCulled } from '../../common/core/geometry-utils.js';

export const SURFACE_RELIEF_DEFAULTS = Object.freeze({ preventZFighting: true, inwardAngle: 0.1 });
export const MAX_SURFACE_RELIEF_ANGLE = 45;

const SURFACE_SHAPES = new Set(['polygon_prism', 'dodecahedron', 'truncated_icosahedron']);

// Texture assignment stores UVs as subdivision patches. Retain those patches
// during subsequent parameter/transform edits, while keeping the switch editable.
export function preserveSurfaceTextureEdits(owner) {
  if (SURFACE_SHAPES.has(owner?.shapeType)) owner.preserveSubdivisionEdits = true;
}

export function surfaceReliefAngle(parameters) {
  const value = Number(parameters.inwardAngle);
  return parameters.preventZFighting === true
    ? Math.max(
        0,
        Math.min(MAX_SURFACE_RELIEF_ANGLE, Number.isFinite(value) ? value : SURFACE_RELIEF_DEFAULTS.inwardAngle)
      )
    : 0;
}

// Explicit null faces already participate in CB's render, paint, UV and export
// culling. Keep this topology in the generated Cubes, rather than hiding it in
// a renderer-only approximation which would disappear when baking the Shape.
export function exteriorCubeFaces(visible) {
  return Object.fromEntries(
    ['north', 'south', 'east', 'west', 'up', 'down'].map((name) => [name, visible.includes(name) ? {} : null])
  );
}
const FACE_PLANES = Object.freeze({
  west: [0, 0],
  east: [0, 1],
  down: [1, 0],
  up: [1, 1],
  north: [2, 0],
  south: [2, 1]
});

// Collapse onto the surviving face in its unrotated coordinates. Leaving the
// pivot/rotation unchanged preserves its complete world-space quad, including
// directed negative sizes. Box UV origins compensate for the removed depth.
export function flattenSingleFaceCube(cube) {
  const visible = Object.keys(FACE_PLANES).filter((name) => !isCubeFaceCulled(cube.faces?.[name]));
  if (visible.length !== 1) return cube;
  const face = visible[0],
    [axis, end] = FACE_PLANES[face];
  if (cube.size[axis] === 0) return cube;
  const before = getBlockbenchBoxUv(cube, face);
  cube.position = cube.position.map((value, index) => (index === axis ? value + end * cube.size[axis] : value));
  cube.size = cube.size.map((value, index) => (index === axis ? 0 : value));
  const after = getBlockbenchBoxUv(cube, face),
    uv = cube.uv || [0, 0];
  cube.uv = [uv[0] + before[0] - after[0], uv[1] + before[1] - after[1]];
  return cube;
}
