import assert from 'node:assert/strict';
import { Cube, CubeBricksProject } from '../../../src/model.js';
import { captureUvLayout, compareUvLayouts } from '../../../src/texture/uv/uv-remap-record.js';
import {
  parseUvRemap,
  remapUvPixels,
  uvRemapSources,
  uvRemapTargets,
  uvRemapBatches
} from '../../../src/texture/uv/uv-remap-raster.js';

const face = (textureUid, slots, extra = {}) => ({ textureUid, slots, ...extra });
const record = (changes) => ({
  format: 'cubebricks-uv-remap',
  version: 1,
  sourceTextures: [
    { uid: 'a', name: 'a.png', width: 4, height: 4, pixelWidth: 4, pixelHeight: 4 },
    { uid: 'b', name: 'b.png', width: 4, height: 4, pixelWidth: 4, pixelHeight: 4 }
  ],
  targetTextures: [{ uid: 'merged', name: 'merged.png', width: 8, height: 4, pixelWidth: 8, pixelHeight: 4 }],
  changes,
  added: [],
  removed: []
});
const slots = (x, y, w, h) => [
  [x, y],
  [x + w, y],
  [x, y + h],
  [x + w, y + h]
];
const pixels = (width, height, offset = 0) => ({
  width,
  height,
  data: Uint8ClampedArray.from({ length: width * height * 4 }, (_, i) =>
    i % 4 === 3 ? 128 : (Math.floor(i / 4) + offset + (i % 4)) % 256
  )
});
const rgba = (image, x, y) => [...image.data.slice((y * image.width + x) * 4, (y * image.width + x) * 4 + 4)];
const empty = (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) });
const a = pixels(4, 4),
  b = pixels(4, 4, 70);
const merged = record([
  { before: face('a', slots(0, 0, 4, 4)), after: face('merged', slots(0, 0, 4, 4)) },
  { before: face('b', slots(0, 0, 4, 4)), after: face('merged', slots(4, 0, 4, 4)) }
]);
const output = empty(8, 4);
remapUvPixels(merged, 'a', a, 'merged', output);
remapUvPixels(merged, 'b', b, 'merged', output);
for (let y = 0; y < 4; y++)
  for (let x = 0; x < 4; x++) {
    assert.deepEqual(rgba(output, x, y), rgba(a, x, y));
    assert.deepEqual(rgba(output, x + 4, y), rgba(b, x, y));
  }
assert.deepEqual(
  uvRemapSources(merged).map((texture) => texture.uid),
  ['a', 'b']
);
assert.deepEqual(
  uvRemapTargets(merged).map((texture) => texture.uid),
  ['merged']
);
assert.deepEqual(
  uvRemapBatches([
    ['a1', 'a2', 'a3'],
    ['b1', 'b2']
  ]),
  [
    ['a1', 'b1'],
    ['a2', 'b2'],
    ['a3', 'b2']
  ]
);
assert.deepEqual(uvRemapBatches([['base'], ['v1', 'v2', 'v3']]), [
  ['base', 'v1'],
  ['base', 'v2'],
  ['base', 'v3']
]);
assert.deepEqual(uvRemapBatches([[], ['b']]), []);

for (const [sourceSlots, expected] of [
  [slots(0, 0, 4, 4), (x, y) => [x, y]],
  [slots(4, 0, -4, 4), (x, y) => [3 - x, y]],
  [slots(0, 4, 4, -4), (x, y) => [x, 3 - y]],
  [
    [
      [4, 0],
      [4, 4],
      [0, 0],
      [0, 4]
    ],
    (x, y) => [3 - y, x]
  ],
  [
    [
      [0, 4],
      [0, 0],
      [4, 4],
      [4, 0]
    ],
    (x, y) => [y, 3 - x]
  ]
]) {
  const layout = record([{ before: face('a', sourceSlots), after: face('merged', slots(2, 0, 4, 4)) }]);
  const next = remapUvPixels(layout, 'a', a, 'merged', empty(8, 4));
  for (let y = 0; y < 4; y++)
    for (let x = 0; x < 4; x++)
      assert.deepEqual(
        rgba(next, x + 2, y),
        rgba(a, ...expected(x, y)),
        'rotated and mirrored UVs retain their actual face correspondence'
      );
  assert.deepEqual(rgba(next, 0, 0), [0, 0, 0, 0], 'unassigned/new UV pixels remain transparent');
}
const tiled = record([
  { before: face('a', slots(-2, -1, 8, 4), { tiled: true }), after: face('merged', slots(0, 0, 8, 4)) }
]);
const tiledOutput = remapUvPixels(tiled, 'a', a, 'merged', empty(8, 4));
for (let y = 0; y < 4; y++)
  for (let x = 0; x < 8; x++)
    assert.deepEqual(
      rgba(tiledOutput, x, y),
      rgba(a, (x - 2 + 8) % 4, (y - 1 + 4) % 4),
      'tiled UVs repeat beyond either side of the texture'
    );
const targetRotated = record([
  {
    before: face('a', slots(0, 0, 4, 4)),
    after: face('merged', [
      [4, 0],
      [4, 4],
      [0, 0],
      [0, 4]
    ])
  }
]);
const rotatedOutput = remapUvPixels(targetRotated, 'a', a, 'merged', empty(8, 4));
for (let y = 0; y < 4; y++)
  for (let x = 0; x < 4; x++)
    assert.deepEqual(
      rgba(rotatedOutput, x, y),
      rgba(a, y, 3 - x),
      'destination rotation uses inverse sampling without internal gaps'
    );
const highResolution = record([{ before: face('a', slots(0, 0, 4, 4)), after: face('merged', slots(2, 0, 4, 4)) }]);
const highSource = pixels(8, 8),
  highOutput = remapUvPixels(highResolution, 'a', highSource, 'merged', empty(16, 8));
for (let y = 0; y < 8; y++)
  for (let x = 0; x < 8; x++)
    assert.deepEqual(
      rgba(highOutput, x + 4, y),
      rgba(highSource, x, y),
      'physical PNG resolution is independent of logical UV units'
    );
const partial = record([{ before: face('a', slots(0, 0, 2, 4)), after: face('merged', slots(2, 0, 2, 4)) }]);
partial.unchanged = [{ before: face('b', slots(0, 0, 4, 4)), after: face('merged', slots(4, 0, 4, 4)) }];
assert.deepEqual(
  uvRemapSources(partial).map((texture) => texture.uid),
  ['a', 'b']
);
assert.deepEqual(rgba(remapUvPixels(partial, 'b', b, 'merged', empty(8, 4)), 4, 0), rgba(b, 0, 0));

const assets = [{ _uid: 'a', id: 'a', name: 'a.png', uvWidth: 4, uvHeight: 4 }];
const cube = new Cube({
  uid: 'cube',
  uvMode: 'face',
  faces: { north: { texture: '#a', uv: [0, 0, 4, 4], rotation: 90 } }
});
const project = new CubeBricksProject({ formatId: 'bedrock_entity', elements: [cube] });
const before = captureUvLayout(project, assets);
project.elements[0].faces.north.uv = [4, 0, 8, 4];
project.elements[0].faces.south = { texture: '#a', uv: [0, 0, 4, 4] };
const after = captureUvLayout(project, assets),
  delta = compareUvLayouts(before, after);
assert.equal(delta.changes.length, 1);
assert.equal(delta.added.length, 1, 'new UVs are stored separately from old-to-new mappings');
assert.equal(delta.changes[0].before.rotation, 90);
assert(!JSON.stringify(delta).includes('data:image'), 'UV records do not duplicate textures or layer rasters');
assert.deepEqual(parseUvRemap(JSON.stringify(delta)), delta);
assert.equal(compareUvLayouts(after, after), null, 'no-op UV edits never generate files');
assert.throws(() => parseUvRemap('{"format":"unknown"}'));
assert.throws(() => parseUvRemap('not JSON'), /ui\.uv-remap-invalid/);
assert.throws(() => parseUvRemap({ ...merged, changes: [null] }), /ui\.uv-remap-invalid/);
const damaged = structuredClone(merged);
damaged.changes[0].before.slots[0][0] = Infinity;
assert.throws(() => parseUvRemap(damaged));
console.log(
  'UV remap: merged sources, unequal variant groups, inverse sampling, UV rotations/flips, tiling, alpha, additions and stable records passed.'
);
