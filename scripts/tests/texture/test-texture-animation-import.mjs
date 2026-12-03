import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { textureAnimationPlan } from '../../../src/common/core/texture-animation-import.js';
import {
  advanceTextureFrames,
  setTextureFramePosition,
  textureFramePosition
} from '../../../src/common/core/frame-links.js';
const { readTextureAnimationMetadata } = createRequire(import.meta.url)(
  '../../../electron/io/texture-animation-metadata.cjs'
);
assert.equal(textureAnimationPlan({}, 16, 64), null);
const simple = textureAnimationPlan({ animation: {} }, 16, 64);
assert.deepEqual([simple.width, simple.height, simple.count, simple.fps], [16, 16, 4, 20]);
assert.deepEqual(
  simple.frames.map((frame) => frame.index),
  [0, 1, 2, 3]
);
const grid = textureAnimationPlan(
  { animation: { width: 8, height: 4, frametime: 4, interpolate: true, frames: [2, { index: 0, time: 8 }, 2] } },
  16,
  8
);
assert.deepEqual(grid.frames, [
  { index: 2, duration: 1 },
  { index: 0, duration: 2 },
  { index: 2, duration: 1 }
]);
assert.equal(grid.fps, 5);
assert.equal(grid.interpolate, true);
assert.deepEqual(
  textureAnimationPlan({ animation: { width: 8 } }, 16, 8).frames.map((frame) => frame.index),
  [0, 1]
);
assert.deepEqual(
  textureAnimationPlan({ animation: { height: 4 } }, 16, 8).frames.map((frame) => frame.index),
  [0, 1]
);
assert.throws(() => textureAnimationPlan({ animation: { width: 7, height: 4 } }, 16, 8));
assert.throws(() => textureAnimationPlan({ animation: { frames: [9] } }, 16, 64));
assert.throws(() => textureAnimationPlan({ animation: { frametime: 0 } }, 16, 64));
const asset = { animation: { fps: 5, frames: grid.frames.map((frame, index) => ({ ...frame, uid: `f${index}` })) } };
advanceTextureFrames(asset, 0.2);
assert.equal(textureFramePosition(asset), 1);
advanceTextureFrames(asset, 0.2);
assert.equal(textureFramePosition(asset), 1.5);
advanceTextureFrames(asset, 0.2);
assert.equal(textureFramePosition(asset), 2);
advanceTextureFrames(asset, 0.2);
assert.equal(textureFramePosition(asset), 0);
setTextureFramePosition(asset, 1.25);
advanceTextureFrames(asset, 800);
assert.equal(textureFramePosition(asset), 1.25);
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'cubebricks-mcmeta-'));
try {
  const png = path.join(root, 'sample.png'),
    metadata = { animation: { frametime: 4, frames: [0, 1] } };
  assert.equal(await readTextureAnimationMetadata({ filePath: png }), null);
  await fs.writeFile(`${png}.mcmeta`, '\ufeff' + JSON.stringify(metadata));
  assert.deepEqual(await readTextureAnimationMetadata({ filePath: png }), metadata);
  assert.equal(await readTextureAnimationMetadata({ filePath: path.join(root, 'wrong.txt') }), null);
  await fs.writeFile(`${png}.mcmeta`, '{');
  await assert.rejects(() => readTextureAnimationMetadata({ filePath: png }));
  await fs.writeFile(`${png}.mcmeta`, JSON.stringify({ texture: { blur: false } }));
  assert.equal(await readTextureAnimationMetadata({ filePath: png }), null);
} finally {
  assert.equal(path.dirname(root), os.tmpdir());
  await fs.rm(root, { recursive: true, force: true });
}
console.log(
  'Animation metadata: companion loading, slicing plan, sequence, timing, interpolation and validation passed.'
);
