import assert from 'node:assert/strict';
import { createBrushSymmetryMapping } from '../../../src/paint/brush-symmetry.js';
import { createPaintFaceProjection } from '../../../src/paint/face-projection.js';
import { createPaintStrokeController } from '../../../src/paint/stroke-controller.js';
import { createScenePaintController } from '../../../src/paint/scene-controller.js';

const size = 96,
  slots = [
    [0, 0],
    [size, 0],
    [0, size],
    [size, size]
  ];
const transforms = [
  { permutation: [1, 0, 3, 2], pixel: (x, y) => [size - 1 - x, y] },
  { permutation: [2, 3, 0, 1], pixel: (x, y) => [x, size - 1 - y] },
  { permutation: [3, 2, 1, 0], pixel: (x, y) => [size - 1 - x, size - 1 - y] },
  { permutation: [1, 3, 0, 2], pixel: (x, y) => [size - 1 - y, x] },
  { permutation: [0, 2, 1, 3], pixel: (x, y) => [y, x] }
];
const state = {
  paintColor: '#123456',
  paintBrushShape: 'square',
  paintBrushAa: false,
  paintBrushDepth: 0,
  alphaLock: false,
  paintIgnoreTransparent: false,
  textureAssets: [],
  paintSelection: null
};
let diameter = 2;
const stroke = createPaintStrokeController({
  state,
  clamp: (n, min, max) => Math.max(min, Math.min(max, n)),
  paintSetting: () => ({ size: diameter }),
  paintToolOpacity: () => 1,
  paintToolErasing: () => false
});
function canvas() {
  const pixels = new Map();
  const result = { width: size, height: size, pixels };
  result.getContext = () => ({
    save() {},
    restore() {},
    drawImage() {},
    fillRect(x, y) {
      pixels.set(`${x},${y}`, Math.max(pixels.get(`${x},${y}`) || 0, this.globalAlpha));
    }
  });
  return result;
}
function paint(mapping = null, from = [39, 40], to = [43, 42]) {
  const image = canvas();
  stroke.drawPaintSegment(
    { canvas: image, context: image.getContext('2d'), tool: 'brush', brushMapping: mapping },
    from,
    to,
    false
  );
  return image.pixels;
}
const sorted = (pixels) => [...pixels].sort(([a], [b]) => a.localeCompare(b));
for (const shape of ['square', 'circle'])
  for (const aa of [false, true])
    for (diameter of [1, 2, 3, 4, 6, 16, 64]) {
      state.paintBrushShape = shape;
      state.paintBrushAa = aa;
      for (const transform of transforms) {
        const mapping = createBrushSymmetryMapping(slots, slots, transform.permutation);
        const expected = new Map(
          [...paint()].map(([key, coverage]) => {
            const [x, y] = key.split(',').map(Number);
            return [transform.pixel(x, y).join(','), coverage];
          })
        );
        assert.deepEqual(
          sorted(paint(mapping)),
          sorted(expected),
          `${shape}/${aa}/${diameter}/${transform.permutation}`
        );
      }
    }

// Exercise real scene dispatch as well as the stamp rasterizer, including a
// different UV rotation on the destination and a hit exactly on a pixel edge.
const previousDocument = globalThis.document;
globalThis.document = { createElement: () => canvas() };
try {
  diameter = 2;
  state.paintBrushShape = 'square';
  state.paintBrushAa = false;
  const assets = [
    { _uid: 'source', uvWidth: size, uvHeight: size },
    { _uid: 'target', uvWidth: size, uvHeight: size }
  ];
  const cubes = assets.map((asset) => ({
    uid: asset._uid,
    type: 'cube',
    uvMode: 'face',
    faces: { up: { texture: asset._uid, uv: [0, 0, size, size], rotation: 0 } }
  }));
  const points = [
    [0, 0, 0],
    [1, 0, 0],
    [0, 1, 0],
    [1, 1, 0]
  ];
  const initial = {
    uid: 'source',
    cubeUid: 'source',
    cube: cubes[0],
    faceName: 'up',
    facePoints: points,
    point: [40 / size, 42.25 / size, 0]
  };
  state.mode = 'paint';
  state.tool = 'brush';
  state.textureAssets = assets;
  state.activeTextureUid = 'source';
  state.project = { getNode: (uid) => cubes.find((cube) => cube.uid === uid) };
  const assetFor = (id) => assets.find((asset) => asset._uid === id);
  const projection = createPaintFaceProjection({
    state,
    textureCanvas: canvas(),
    textureAssetForReference: assetFor,
    isFaceTiled: () => false,
    animationRasterCache: new Map()
  });
  let sameFace = false;
  const controller = createScenePaintController({
    state,
    sceneCanvas: { getBoundingClientRect: () => ({ left: 0, top: 0 }), setPointerCapture() {} },
    sceneRenderer: { pickDetailed: () => initial, mirrorCache: null },
    textureAssetForReference: assetFor,
    isFaceTiled: () => false,
    paintUvBounds: () => ({ minU: 0, minV: 0, maxU: size, maxV: size }),
    loadTextureAssetImage: async () => ({ naturalWidth: size, naturalHeight: size }),
    paintSymmetryFaceKey: (hit) => `${hit.uid}:${hit.faceName}`,
    paintSymmetryRelatedHits: (hit) => [
      hit,
      {
        ...hit,
        uid: sameFace ? 'source' : 'target',
        cubeUid: sameFace ? 'source' : 'target',
        cube: cubes[sameFace ? 0 : 1],
        point: [1 - hit.point[0], hit.point[1], 0],
        symmetryPermutation: [1, 0, 3, 2]
      }
    ],
    drawPaintSegment(surface, from, to) {
      surface.rootDrag.holisticStroke = false;
      surface.rootDrag.historyAssets.add(surface.asset._uid);
      stroke.drawPaintSegment(surface, from, to, false);
    },
    toast(message) {
      throw Error(message);
    }
  });
  for (const rotation of [0, 90, 180, 270]) {
    cubes[1].faces.up.rotation = rotation;
    controller.startScenePaintPointer({ pointerId: 1, preventDefault() {} }, 0, 0);
    await state.dragging.queue;
    const surfaces = state.dragging.assetSurfaces,
      source = surfaces.get('source'),
      target = surfaces.get('target');
    const mapping = projection.faceBrushSymmetryMapping(
      initial,
      { ...source, cube: cubes[0], faceName: 'up' },
      { ...initial, cube: cubes[1], symmetryPermutation: [1, 0, 3, 2] },
      { ...target, cube: cubes[1], faceName: 'up' }
    );
    const expected = new Map(
      [...source.canvas.pixels].map(([key, value]) => [mapping.point(...key.split(',').map(Number)).join(','), value])
    );
    assert.deepEqual(sorted(target.canvas.pixels), sorted(expected), `scene symmetry with UV rotation ${rotation}`);
  }
  sameFace = true;
  controller.startScenePaintPointer({ pointerId: 1, preventDefault() {} }, 0, 0);
  await state.dragging.queue;
  const primary = paint(null, [40, 42], [40, 42]);
  const reflected = [...primary].map(([key, coverage]) => {
    const [x, y] = key.split(',').map(Number);
    return [`${size - 1 - x},${y}`, coverage];
  });
  assert.deepEqual(
    sorted(state.dragging.assetSurfaces.get('source').canvas.pixels),
    sorted(new Map([...primary, ...reflected])),
    'a face that mirrors onto itself keeps the original and transformed stamps separate'
  );
} finally {
  globalThis.document = previousDocument;
}
console.log(
  'Brush symmetry: odd/even sizes, square/circle AA, flips, rotation, diagonal strokes and scene UV mapping passed.'
);
