import assert from 'node:assert/strict';
import { brushPixelOffsets } from '../../../src/paint/brush-footprint.js';
import { rasterBrushLine, brushLinePixels } from '../../../src/paint/brush-line-raster.js';
import {
  rememberTextureBrushEnd,
  textureBrushConnection,
  rememberSceneBrushEnd,
  sceneBrushConnection,
  brushFacePixelCenter
} from '../../../src/paint/stroke-connection.js';
import { createPaintFaceProjection } from '../../../src/paint/face-projection.js';
import { createPaintStrokeController } from '../../../src/paint/stroke-controller.js';
import { createScenePaintController } from '../../../src/paint/scene-controller.js';

const pixels = (rows) => new Map([...brushLinePixels(rows)].map(([x, y, coverage]) => [`${x},${y}`, coverage]));
for (const shape of ['square', 'circle'])
  for (const aa of [false, true])
    for (const size of [1, 2, 3, 4, 5, 6, 16, 64]) {
      const actual = pixels(rasterBrushLine([30, 30], [30, 30], { shape, aa, size }));
      assert.deepEqual(
        actual,
        new Map(brushPixelOffsets(size, shape, aa).map(([x, y, coverage]) => [`${x + 30},${y + 30}`, coverage])),
        'zero-length caps preserve existing odd/even brush footprints'
      );
    }

// An independent distance/slab reference measures the whole swept geometry.
// No stamp accumulation is used, including at the two end caps.
for (const shape of ['square', 'circle'])
  for (const aa of [false, true])
    for (const size of [1, 2, 3, 4, 7]) {
      const from = [5, 6],
        to = [17, 11],
        bias = size % 2 ? 0 : 0.5,
        radius = size / 2;
      const a = from.map((n) => n + 0.5 + bias),
        b = to.map((n) => n + 0.5 + bias),
        dx = b[0] - a[0],
        dy = b[1] - a[1];
      function inside(x, y) {
        if (shape === 'circle' && size > 1) {
          const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy)));
          return Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t) <= radius;
        }
        let lower = 0,
          upper = 1;
        for (const [position, origin, direction] of [
          [x, a[0], dx],
          [y, a[1], dy]
        ]) {
          if (!direction) {
            if (Math.abs(position - origin) >= radius) return false;
            continue;
          }
          const t0 = (position - radius - origin) / direction,
            t1 = (position + radius - origin) / direction;
          lower = Math.max(lower, Math.min(t0, t1));
          upper = Math.min(upper, Math.max(t0, t1));
        }
        return upper - lower > 1e-10;
      }
      const reference = new Map();
      for (let y = 0; y < 20; y++)
        for (let x = 0; x < 26; x++) {
          let count = 0;
          if (aa)
            for (let sy = 0; sy < 4; sy++)
              for (let sx = 0; sx < 4; sx++) count += inside(x + (sx + 0.5) / 4, y + (sy + 0.5) / 4);
          else count = inside(x + 0.5, y + 0.5) ? 16 : 0;
          if (count) reference.set(`${x},${y}`, count / 16);
        }
      const actual = pixels(rasterBrushLine(from, to, { shape, aa, size }));
      assert.deepEqual(actual, reference, `${shape}/${aa}/${size}: one complete line with unified coverage`);
      assert.deepEqual(
        actual,
        pixels(rasterBrushLine(to, from, { shape, aa, size })),
        'endpoint direction does not change the raster'
      );
    }
const diagonal = rasterBrushLine([0, 0], [2048, 2048], { size: 32, shape: 'circle', aa: true });
assert(
  diagonal.reduce((sum, row) => sum + row.coverage.byteLength, 0) < 300000,
  'diagonal storage follows stroke area rather than bounding-box area'
);

const project = {},
  asset = { _uid: 'a', uvWidth: 32, uvHeight: 32 },
  canvas = { width: 32, height: 32 };
rememberTextureBrushEnd(project, asset, [4, 5], canvas);
assert.deepEqual(textureBrushConnection(project, asset, canvas), [4, 5]);
assert.equal(textureBrushConnection({}, asset, canvas), null);
assert.equal(textureBrushConnection(project, { _uid: 'other' }, canvas), null);
assert.equal(textureBrushConnection(project, asset, { width: 64, height: 32 }), null);
const points = [
  [0, 0, 0],
  [1, 0, 0],
  [0, 1, 0],
  [1, 1, 0]
];
let current = { uid: 'a', cubeUid: 'a', faceName: 'up', point: [4.1 / 32, 5.9 / 32, 0], facePoints: points };
rememberSceneBrushEnd(project, current, 'a', [4, 5], canvas);
assert(sceneBrushConnection(project, current, 'a'));
assert.deepEqual(
  textureBrushConnection(project, asset, canvas),
  [4, 5],
  'the texture view can connect the preceding model stroke without a face check'
);
assert.equal(sceneBrushConnection(project, { ...current, faceName: 'south' }, 'a'), null);
assert.equal(sceneBrushConnection(project, { ...current, instanceKey: 'mirror' }, 'a'), null);
assert.equal(sceneBrushConnection(project, { ...current, uid: 'other', cubeUid: 'other' }, 'a'), null);
assert.equal(sceneBrushConnection(project, current, 'other-texture'), null);
rememberTextureBrushEnd(project, asset, [8, 9], canvas);
assert.equal(
  sceneBrushConnection(project, current, 'a'),
  null,
  '2D input must not invent a unique 3D face for its UV point'
);

// Exercise actual scene dispatch, including symmetry and captured opacity/AA.
const size = 32,
  outputs = new Map(),
  lineCalls = [];
function image() {
  const raster = new Map(),
    canvas = { width: size, height: size, pixels: raster };
  canvas.getContext = () => ({
    save() {},
    restore() {},
    drawImage() {},
    fillRect(x, y) {
      raster.set(`${x},${y}`, Math.max(raster.get(`${x},${y}`) || 0, this.globalAlpha));
    }
  });
  return canvas;
}
const assets = [{ ...asset }, { _uid: 'b', uvWidth: 32, uvHeight: 32 }];
const cubes = assets.map((asset) => ({
  uid: asset._uid,
  type: 'cube',
  uvMode: 'face',
  faces: {
    up: { texture: asset._uid, uv: [0, 0, size, size] },
    south: { texture: asset._uid, uv: [0, 0, size, size] }
  }
}));
const state = {
  project: { getNode: (uid) => cubes.find((cube) => cube.uid === uid) },
  textureAssets: assets,
  activeTextureUid: 'a',
  mode: 'paint',
  tool: 'brush',
  paintColor: '#ffffff',
  paintBrushShape: 'circle',
  paintBrushAa: true,
  paintBrushDepth: 0,
  paintBrushSize: 4,
  paintScreenHeight: 32,
  alphaLock: false,
  paintIgnoreTransparent: false
};
const stroke = createPaintStrokeController({
  state,
  clamp: (n, a, b) => Math.max(a, Math.min(b, n)),
  paintSetting: () => ({ size: state.paintBrushSize }),
  paintToolOpacity: () => 0.5,
  paintToolErasing: () => false
});
const assetFor = (uid) => assets.find((asset) => asset._uid === uid);
const projection = createPaintFaceProjection({
  state,
  textureCanvas: canvas,
  textureAssetForReference: assetFor,
  isFaceTiled: () => false,
  animationRasterCache: new Map()
});
const center = brushFacePixelCenter(current, { cube: cubes[0], faceName: 'up', asset: assets[0] }, canvas, projection);
assert.deepEqual(center.hit.point, [4.5 / 32, 5.5 / 32, 0], '3D endpoints snap to texel centers');
function prepare(surface) {
  surface.rootDrag.holisticStroke = false;
  surface.rootDrag.historyAssets.add(surface.asset._uid);
  surface.rootDrag.touchedSurfaces.add(surface.baseSurface);
}
let faceName = 'up';
const previousDocument = globalThis.document;
globalThis.document = { createElement: () => image() };
try {
  const renderer = {
    pickDetailed: (_project, x, y) => ({
      uid: 'a',
      cubeUid: 'a',
      cube: cubes[0],
      faceName,
      facePoints: points,
      point: [x / 100, y / 100, 0]
    }),
    projectPoint: (p) => ({ x: p[0] * 100, y: p[1] * 100, behind: false }),
    rayAt: (x, y) => ({ origin: [x / 100, y / 100, 1], direction: [0, 0, -1] })
  };
  const controller = createScenePaintController({
    state,
    sceneCanvas: {
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
      setPointerCapture() {}
    },
    sceneRenderer: renderer,
    textureAssetForReference: assetFor,
    isFaceTiled: () => false,
    paintUvBounds: () => ({ minU: 0, minV: 0, maxU: size, maxV: size }),
    loadTextureAssetImage: async () => ({ naturalWidth: size, naturalHeight: size }),
    paintSymmetryFaceKey: (hit) => `${hit.uid}:${hit.faceName}`,
    paintSymmetryRelatedHits: (hit) => [
      hit,
      {
        ...hit,
        uid: 'b',
        cubeUid: 'b',
        cube: cubes[1],
        point: [1 - hit.point[0], hit.point[1], 0],
        symmetryPermutation: [1, 0, 3, 2]
      }
    ],
    drawPaintSegment(surface, from, to) {
      prepare(surface);
      stroke.drawPaintSegment(surface, from, to, false);
    },
    drawBrushConnection(surface, from, to) {
      prepare(surface);
      lineCalls.push([surface.asset._uid, from, to]);
      stroke.drawBrushConnection(surface, from, to, false);
    },
    drawScreenPaintPixel(surface, x, y, coverage) {
      prepare(surface);
      stroke.drawScreenPaintPixel(surface, x, y, coverage);
    },
    flushScreenPaintSurface() {},
    syncPaintedTextureNow() {},
    renderScene() {},
    activateProjectTexture(index) {
      state.activeTextureUid = assets[index]._uid;
    },
    commitPaintedTextureAsset(asset, canvas) {
      outputs.set(asset._uid, new Map(canvas.pixels));
    },
    capturePaintStyle: stroke.capturePaintStyle,
    toast(message) {
      throw Error(message);
    }
  });
  async function draw(x, y, options = {}) {
    controller.startScenePaintPointer({
      clientX: ((x + 0.2) / size) * 100,
      clientY: ((y + 0.8) / size) * 100,
      pointerId: 1,
      preventDefault() {},
      ...options
    });
    const drag = state.dragging;
    await drag.queue;
    await controller.finishScenePaintDrag(drag);
    state.dragging = null;
  }
  await draw(4, 5);
  await draw(20, 14, { shiftKey: true });
  assert.equal(lineCalls.length, 2, 'the line is rasterized through both direct and mirrored branches');
  assert.deepEqual(lineCalls[0], ['a', [4, 5], [20, 14]]);
  const expected = new Map(
    [...pixels(rasterBrushLine([4, 5], [20, 14], { size: 4, shape: 'circle', aa: true }))].map(([key, coverage]) => [
      key,
      coverage * 0.5
    ])
  );
  assert.deepEqual(outputs.get('a'), expected, 'captured brush opacity and unified AA are applied once');
  assert.deepEqual(
    outputs.get('b'),
    new Map(
      [...expected].map(([key, coverage]) => {
        const [x, y] = key.split(',').map(Number);
        return [`${size - 1 - x},${y}`, coverage];
      })
    ),
    'the complete raster is mirrored without changing even-size coverage'
  );
  faceName = 'south';
  await draw(12, 10, { shiftKey: true });
  assert.equal(lineCalls.length, 2, 'a different face cannot create a connector');
  await draw(24, 20, { ctrlKey: true, shiftKey: true });
  assert(outputs.get('a').size > 30, 'Ctrl+Shift connects the screen-space brush on its source face');
  assert.deepEqual(
    outputs.get('a'),
    new Map(
      [...pixels(rasterBrushLine([12, 10], [24, 20], { size: 4, shape: 'circle', aa: true }))].map(
        ([key, coverage]) => [key, coverage * 0.5]
      )
    ),
    'screen-space AA is evaluated on the complete connector, not repeated dabs'
  );
  const direct = outputs.get('a'),
    mirrored = outputs.get('b');
  assert.deepEqual(
    mirrored,
    new Map(
      [...direct].map(([key, coverage]) => {
        const [x, y] = key.split(',').map(Number);
        return [`${size - 1 - x},${y}`, coverage];
      })
    ),
    'screen-space connector shares its complete AA mask with symmetry'
  );
} finally {
  globalThis.document = previousDocument;
}
console.log(
  'Shift brush connections: pixel-center anchors, whole-line AA, symmetry, screen space and face isolation passed.'
);
