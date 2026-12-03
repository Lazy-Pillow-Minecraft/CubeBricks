import assert from 'node:assert/strict';
import { uvGradientColor, uvRemapPreviewLayout, uvPreviewSegments } from '../../../src/texture/uv/uv-remap-preview.js';

const slots = (x, y, w, h) => [
  [x, y],
  [x + w, y],
  [x, y + h],
  [x + w, y + h]
];
const texture = { uid: 'old', name: 'old.png', width: 8, height: 8, pixelWidth: 64, pixelHeight: 64 };
const target = { ...texture, uid: 'new', name: 'new.png' };
const face = (textureUid, points, tiled = false) => ({ textureUid, slots: points, tiled });
const before = face('old', slots(0, 0, 4, 4)),
  after = face('new', slots(4, 4, 4, 4));
const mapping = { before, after };
const record = {
  sourceTextures: [texture],
  targetTextures: [target],
  changes: [mapping],
  unchanged: [],
  added: [{ after: face('new', slots(0, 0, 2, 2)) }],
  removed: [{ before: face('old', slots(6, 0, 2, 2)) }]
};
const original = JSON.stringify(record);

assert.deepEqual(uvGradientColor([0, 0]), [255, 0, 0]);
assert.deepEqual(uvGradientColor([1, 0]), [255, 255, 0]);
assert.deepEqual(uvGradientColor([1, 1]), [0, 0, 255]);
assert.deepEqual(uvGradientColor([0, 1]), [0, 255, 0]);
assert.deepEqual(uvGradientColor([0.5, 0.5]), [128, 128, 64]);
const layout = uvRemapPreviewLayout(record);
assert.equal(layout.before[0].mappings.length, 2, 'old preview includes removed faces');
assert.equal(layout.after[0].mappings.length, 2, 'new preview includes additions');
const old = [...uvPreviewSegments(before, texture)],
  moved = [...uvPreviewSegments(after, target, before, texture)];
assert.equal(moved.length, 4);
for (let i = 0; i < 4; i++) {
  assert.deepEqual(moved[i].sourceStart, old[i].sourceStart, 'moving a UV keeps its old gradient coordinate');
  assert.deepEqual(moved[i].sourceEnd, old[i].sourceEnd);
}
assert.notDeepEqual(
  uvGradientColor(moved[0].sourceStart),
  uvGradientColor(moved[0].start),
  'destination position never recolors a moved face'
);
const mirrored = face('old', slots(8, 0, -8, 8));
const normal = face('new', slots(0, 0, 8, 8));
const flipped = [...uvPreviewSegments(normal, target, mirrored, texture)];
assert.deepEqual(flipped[0].sourceStart, [1, 0]);
assert.deepEqual(flipped[0].sourceEnd, [0, 0]);
assert.deepEqual(
  uvGradientColor(flipped[0].sourceStart),
  [255, 255, 0],
  'mirrors carry the old right-hand color to the new left edge'
);
const rotated = face('old', [
  [8, 0],
  [8, 8],
  [0, 0],
  [0, 8]
]);
assert.deepEqual(
  [...uvPreviewSegments(normal, target, rotated, texture)][0].sourceEnd,
  [1, 1],
  'UV quarter turns carry corner colors'
);
assert(
  [...uvPreviewSegments(record.added[0].after, target, null, null)].every((segment) => segment.sourceStart === null),
  'new UVs have no invented old colors'
);

const tiledFull = face('old', slots(0, 0, 64, 64), true);
const tiledNormal = [...uvPreviewSegments(normal, target, tiledFull, texture)];
assert.deepEqual(tiledNormal[1].sourceEnd, [1, 1], 'the bottom/right corner stays blue rather than wrapping to red');
assert.deepEqual(tiledNormal[2].sourceEnd, [0, 1], 'the old bottom-left corner stays green');
const tiled = face('old', slots(-32, 0, 128, 64), true);
const repeated = [...uvPreviewSegments(normal, target, tiled, texture)];
assert(repeated.length > 4, 'tile seams split a preview edge instead of connecting across the texture');
for (const segment of [...repeated, ...uvPreviewSegments(tiled, texture)]) {
  for (const point of [segment.start, segment.end, segment.sourceStart, segment.sourceEnd])
    assert(point.every((n) => Number.isFinite(n) && n >= -1e-8 && n <= 1 + 1e-8));
}
const dense = face('old', slots(-1e8, 0, 2e8, 64), true);
assert([...uvPreviewSegments(normal, target, dense, texture)].length < 1000, 'dense tiled previews have bounded work');
assert.equal(JSON.stringify(record), original, 'comparison rendering is read-only');
console.log(
  'UV comparison preview: global corner colors, old-to-new correspondence, mirrors, rotations, additions, tile seams and bounded work passed.'
);
