import assert from 'node:assert/strict';
import { packSceneVertices, SCENE_VERTEX_BYTES } from '../../../src/render/scene-vertex-buffer.js';
import { pushVertex } from '../../../src/render/vertex-data.js';
import { WebGLSceneRenderer } from '../../../src/render/webgl-renderer.js';

function triangle(rect, size) {
  const vertices = [];
  for (const uv of [
    [rect[0], rect[1]],
    [rect[0], rect[3]],
    [rect[2], rect[1]]
  ])
    pushVertex(
      vertices,
      [1, 2, 3],
      [0.2, 0.4, 0.6, 1],
      [0, 1, 0],
      uv.map((v, i) => v / size[i])
    );
  return vertices;
}
for (const size of [
  [32, 32],
  [16384, 8192]
]) {
  for (const rect of [
    [8, 8, 24, 24],
    [24, 24, 8, 8],
    [8.75, 8.25, 8.9, 8.9],
    [8, 8, 8, 8],
    [0, 0, ...size]
  ]) {
    const vertices = triangle(rect, size),
      original = [...vertices],
      packed = packSceneVertices(vertices, size);
    assert.equal(packed.byteLength, 3 * 56, 'UV guards add eight GPU bytes per vertex');
    assert.deepEqual(vertices, original, 'CPU meshes and UVs are untouched');
    const floats = new Float32Array(packed.buffer),
      shorts = new Uint16Array(packed.buffer);
    for (let vertex = 0; vertex < 3; vertex++) {
      assert.deepEqual(
        [...floats.slice(vertex * 14, vertex * 14 + 12)],
        [...new Float32Array(vertices.slice(vertex * 12, vertex * 12 + 12))]
      );
      const bounds = [...shorts.slice(vertex * 28 + 24, vertex * 28 + 28)].map((value) => value / 65535);
      for (let axis = 0; axis < 2; axis++) {
        const low = Math.min(rect[axis], rect[axis + 2]),
          high = Math.max(rect[axis], rect[axis + 2]);
        const first = Math.floor(low),
          last = Math.max(first, Math.ceil(high) - 1);
        assert.equal(Math.floor(bounds[axis] * size[axis]), first, 'lower clamp stays in the original edge texel');
        assert.equal(
          Math.floor(bounds[axis + 2] * size[axis]),
          Math.min(size[axis] - 1, last),
          'upper clamp stays in the original edge texel'
        );
      }
    }
  }
}

const renderer = Object.create(WebGLSceneRenderer.prototype),
  calls = [];
renderer.texturePixelSize = [32, 32];
renderer.gl = {
  ARRAY_BUFFER: 1,
  bindBuffer() {},
  bufferSubData: (target, offset, values) => calls.push({ offset, values })
};
const vertices = triangle([8, 8, 24, 24], [32, 32]),
  target = Array(9 * 12).fill(0);
renderer.patchGeometryBuffer(
  {},
  target,
  new Map([['edited', { start: 6, count: 3 }]]),
  vertices,
  new Map([['edited', { start: 0, count: 3 }]]),
  new Set(['edited'])
);
assert.equal(calls.length, 1, 'an edit remains one partial buffer update');
assert.equal(calls[0].offset, 6 * SCENE_VERTEX_BYTES);
assert.equal(calls[0].values.byteLength, 3 * SCENE_VERTEX_BYTES);
assert.deepEqual(target.slice(6 * 12), [...new Float32Array(vertices)], 'the CPU cache keeps its original stride');
console.log(
  'Face UV guards: compact GPU layout, exact CPU UVs, flipped/fractional/zero UVs, large atlases and partial edits passed.'
);
