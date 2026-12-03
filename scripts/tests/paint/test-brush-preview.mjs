import assert from 'node:assert/strict';
import {
  brushPixelOffsets,
  brushFootprintPixels,
  pixelBoundarySegments,
  facePixelFrame,
  footprintWorldLines
} from '../../../src/paint/brush-footprint.js';
import { createPaintStrokeController } from '../../../src/paint/stroke-controller.js';
import { createPaintFaceProjection } from '../../../src/paint/face-projection.js';
import { createSceneBrushPreviewData } from '../../../src/paint/scene-brush-preview-data.js';
import { createBrushSymmetryMapping } from '../../../src/paint/brush-symmetry.js';
import { layerRasterCache } from '../../../src/common/core/texture-features.js';
import { buildCameraState, projectScreenPoint } from '../../../src/render/viewport-math.js';
import { screenLineVertices } from '../../../src/render/screen-line-geometry.js';

const width = 96,
  height = 96,
  slots = [
    [0, 0],
    [width, 0],
    [0, height],
    [width, height]
  ];
const state = { paintColor: '#ffffff', paintBrushDepth: 0, textureAssets: [], paintSelection: null };
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
let diameter = 1;
const stroke = createPaintStrokeController({
  state,
  clamp,
  paintSetting: () => ({ size: diameter }),
  paintToolOpacity: () => 1,
  paintToolErasing: () => false
});
const mapping = createBrushSymmetryMapping(slots, slots, [1, 0, 3, 2]);
for (const shape of ['square', 'circle'])
  for (const aa of [false, true])
    for (diameter of [1, 2, 3, 4, 6, 16, 64])
      for (const point of [
        [0, 0],
        [42, 43],
        [95, 95]
      ])
        for (const reflected of [null, mapping]) {
          state.paintBrushShape = shape;
          state.paintBrushAa = aa;
          const painted = new Set(),
            canvas = { width, height };
          const context = { save() {}, restore() {}, fillRect: (x, y) => painted.add(y * width + x) };
          const clip = { minU: 0, minV: 0, maxU: width, maxV: height };
          stroke.drawPaintSegment(
            { canvas, context, tool: 'brush', brushMapping: reflected, clip },
            point,
            point,
            false
          );
          const pixels = brushFootprintPixels(point, brushPixelOffsets(diameter, shape, aa), {
            width,
            height,
            clip,
            mapping: reflected
          });
          assert.deepEqual(
            [...pixels].sort((a, b) => a - b),
            [...painted].sort((a, b) => a - b),
            `${shape}/${aa}/${diameter}/${point}/${Boolean(reflected)}: footprint equals real painted pixels`
          );
        }
assert.equal(pixelBoundarySegments(new Set([0, 1, 4, 5]), 4).length, 8, 'no internal edges in a solid 2x2 stamp');
assert.equal(pixelBoundarySegments(new Set([3, 4]), 4).length, 8, 'row ends are not adjacent');
const wrapped = brushFootprintPixels([0, 0], brushPixelOffsets(3), { width: 8, height: 8, wrap: true });
assert.equal(wrapped.size, 9);
assert(wrapped.has(63), 'tiled stamp crosses both repeat seams');

const points = [
  [0, 0, 0],
  [1, 0, 0],
  [0, 1, 0],
  [1, 1, 0]
];
const assets = ['a', 'b'].map((_uid) => ({ _uid, uvWidth: 16, uvHeight: 16 }));
const cubes = assets.map((asset) => ({
  uid: asset._uid,
  type: 'cube',
  uvMode: 'face',
  faces: { up: { texture: asset._uid, uv: [0, 0, 16, 16], rotation: 0 } }
}));
Object.assign(state, {
  activeTextureUid: 'a',
  textureAssets: assets,
  paintBrushShape: 'square',
  paintBrushAa: false,
  project: { getNode: (uid) => cubes.find((cube) => cube.uid === uid) }
});
const assetFor = (id) => assets.find((asset) => asset._uid === id);
const canvas = {
  width: 16,
  height: 16,
  getContext() {
    throw Error('hover must not read pixels without alpha filtering');
  }
};
const projection = createPaintFaceProjection({
  state,
  textureCanvas: canvas,
  textureAssetForReference: assetFor,
  isFaceTiled: () => false,
  animationRasterCache: new Map()
});
let hit = {
  uid: 'a',
  cubeUid: 'a',
  cube: cubes[0],
  faceName: 'up',
  facePoints: points,
  normal: [0, 0, 1],
  point: [4.2 / 16, 6.2 / 16, 0]
};
let style = { size: 2, shape: 'square', aa: false, depth: 0 },
  symmetric = false,
  layerDecodes = 0;
const sampler = createSceneBrushPreviewData({
  state,
  sceneCanvas: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }) },
  sceneRenderer: {},
  textureCanvas: canvas,
  animationRasterCache: new Map(),
  getTextureAtlasEntries: () => assets.map((asset) => ({ uid: asset._uid, width: 16, height: 16 })),
  scenePaintHit: () => hit,
  facePaintTarget: (hit) => ({ cube: hit.cube, asset: assetFor(hit.cube.faces.up.texture), faceName: 'up' }),
  ...projection,
  paintUvBounds: () => ({ minU: 0, minV: 0, maxU: 16, maxV: 16 }),
  isFaceTiled: () => false,
  paintSymmetryRelatedHits: (hit) =>
    symmetric
      ? [
          hit,
          {
            ...hit,
            uid: 'b',
            cubeUid: 'b',
            cube: cubes[1],
            point: [1 - hit.point[0], hit.point[1], 0],
            symmetryPermutation: [1, 0, 3, 2]
          }
        ]
      : [hit],
  hitKey: (hit) => hit.uid,
  capturePaintStyle: () => style,
  screenCellPaintHits: () => [{ sourceHit: hit, paintHit: hit }],
  screenCellUvFootprint: () => [[2, 3]],
  paintFaceDepthNeighbors: () => [],
  loadLayerRaster: async () => {
    layerDecodes++;
    return {
      width: 16,
      height: 16,
      getContext: () => ({
        getImageData: (_x, _y, width, height) => ({ data: new Uint8ClampedArray(width * height * 4).fill(255) })
      })
    };
  }
});
const initial = JSON.stringify({ assets, cubes });
let lines = await sampler(50, 50);
assert.equal(lines.length, 8);
assert(
  lines.every((line) => line.color.every((n) => n === 1) && line.start[2] > 0),
  'white lines sit on the outward side'
);
assert.equal(Math.min(...lines.flatMap((line) => [line.start[0], line.end[0]])), 4 / 16);
assert.equal(
  Math.max(...lines.flatMap((line) => [line.start[0], line.end[0]])),
  6 / 16,
  'even stamp retains its positive half bias'
);
symmetric = true;
assert.equal((await sampler(50, 50)).length, 16, 'mirrored face has its own contour');
assert.equal(
  (await sampler(50, 50, true)).length,
  4,
  'screen-space contour follows the real UV footprint of a virtual pixel'
);
assert.equal(JSON.stringify({ assets, cubes }), initial, 'hover cannot modify model, layers or texture assets');
symmetric = false;
const coldLayer = { uid: 'preview-cold-layer', source: 'data:image/png;base64,cold' };
assets[0].layers = [coldLayer];
assets[0].activeLayerUid = coldLayer.uid;
assert.equal(
  (await sampler(50, 50)).length,
  8,
  'an imported layer previews before its first stroke populates the raster cache'
);
assert.equal(layerDecodes, 0, 'ordinary hover uses atlas dimensions without decoding any layer');
assert(!layerRasterCache.has(coldLayer.uid), 'ordinary hover does not populate or modify editable layers');
state.alphaLock = true;
assert.equal((await sampler(50, 50)).length, 8, 'alpha-locked first hover loads the required layer without painting');
assert.equal(layerDecodes, 1);
await sampler(50, 50);
assert.equal(layerDecodes, 1, 'alpha raster is reused on subsequent hover');
state.alphaLock = false;
layerRasterCache.delete(coldLayer.uid);
delete assets[0].layers;
delete assets[0].activeLayerUid;
style = { ...style, erase: true, alphaLock: true };
assert.deepEqual(await sampler(50, 50), [], 'an alpha-locked eraser cannot paint');

const mask = new Uint8Array(256);
mask[6 * 16 + 4] = 1;
state.paintSelection = { active: true, masks: new Map([['a', { width: 16, height: 16, pixels: mask }]]) };
style = { size: 2, shape: 'square' };
symmetric = false;
assert.equal((await sampler(50, 50)).length, 4, 'outline respects the active selection mask');
state.paintSelection = null;
for (const rotation of [0, 90, 180, 270]) {
  cubes[0].faces.up.rotation = rotation;
  const uv = points.map((point) =>
    projection.facePaintUvContinuous({ ...hit, point }, { cube: cubes[0], asset: assets[0], faceName: 'up' }, canvas)
  );
  const frame = facePixelFrame(uv, points, [0, 0, 1]);
  for (let i = 0; i < 4; i++) {
    const p = frame.point(...uv[i]);
    assert(Math.abs(p[0] - points[i][0]) < 1e-8 && Math.abs(p[1] - points[i][1]) < 1e-8);
    assert(p[2] > 0);
  }
  const contour = footprintWorldLines(new Set([0]), 16, frame);
  assert.equal(contour.length, 4);
  assert(contour.every((line) => line.width === 2));
}
// Width is measured after projection, so both camera types and different
// zoom/depth values retain a genuine two-CSS-pixel line on Windows WebGL.
for (const projection of ['perspective', 'orthographic'])
  for (const zoom of [0.5, 1, 3]) {
    const viewport = { width: 1024, height: 768 };
    const camera = buildCameraState(
      { projection, zoom, yaw: 0.7, pitch: 0.4, panX: 0, panY: 0, target: [0, 0, 0] },
      viewport.width / viewport.height,
      viewport.width,
      viewport.height
    );
    for (const depth of [-3, 0, 3])
      for (const normal of [null, [0, 0, 1]]) {
        const line = { start: [-1, 0, depth], end: [1, 1, depth], color: [1, 1, 1, 1], width: 2, normal };
        const vertices = screenLineVertices([line], camera, viewport, camera.matrix);
        assert.equal(vertices.length, 6 * 12);
        const screen = (offset) => ({
          x: ((vertices[offset] / vertices[offset + 7] + 1) * viewport.width) / 2,
          y: ((1 - vertices[offset + 1] / vertices[offset + 7]) * viewport.height) / 2,
          depth: vertices[offset + 2] / vertices[offset + 7]
        });
        for (const [first, second] of [
          [0, 12],
          [24, 48]
        ]) {
          const a = screen(first),
            b = screen(second);
          assert(Math.abs(Math.hypot(a.x - b.x, a.y - b.y) - 2) < 1e-8, 'quad thickness stays two screen pixels');
          if (!normal) assert(Math.abs(a.depth - b.depth) < 1e-8, 'a camera-facing helper preserves depth');
        }
        if (normal)
          for (let index = 0; index < vertices.length; index += 12) {
            const clipW = vertices[index + 7],
              ndcX = vertices[index] / clipW,
              ndcY = vertices[index + 1] / clipW;
            const eyeDepth = projection === 'perspective' ? clipW : (vertices[index + 2] / clipW) * 30000;
            const units = camera.worldPerPixel * (projection === 'perspective' ? (eyeDepth * zoom) / 42 : 1);
            const worldZ =
              camera.eye[2] +
              camera.forward[2] * eyeDepth +
              ((camera.right[2] * ndcX * viewport.width) / 2) * units +
              ((camera.up[2] * ndcY * viewport.height) / 2) * units;
            assert(Math.abs(worldZ - depth) < 1e-8, 'surface helper depth still belongs to its face plane');
          }
      }
  }
console.log(
  'Brush preview: actual stamp parity, edge contours, even sizes, symmetry, screen cells, masks and read-only projection passed.'
);
