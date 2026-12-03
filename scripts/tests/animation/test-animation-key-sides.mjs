import assert from 'node:assert/strict';
import { CubeBricksProject, Group, exportBlockbench, importBlockbench } from '../../../src/model.js';
import { createAnimationPoseSampler } from '../../../src/animation/preview/pose-sampler.js';
import { setAnimationKey, keyedChannel } from '../../../src/animation/model.js';
import { setAnimationKeyDifference } from '../../../src/animation/keys/key-sides.js';
import { recordAnimationKey } from '../../../src/animation/keys/record-key.js';
import { insertAnimationKey } from '../../../src/animation/keys/insert-key.js';
import { createFunctionCurve } from '../../../src/animation/curves/function-curve.js';
import { setDrawingMode, setDrawingDefinition } from '../../../src/animation/curves/drawing-curve.js';
import { animationCurveOptions } from '../../../src/common/core/animation-format.js';
import { exportBedrockAnimations, importBedrockAnimations } from '../../../src/animation/io/bedrock.js';
import { mirrorAnimationKey } from '../../../src/animation/keys/mirror-curves.js';
import { copyAnimationKeys } from '../../../src/animation/keys/clipboard.js';

const near = (a, b) =>
  a.forEach((value, axis) => assert.ok(Math.abs(value - b[axis]) < 1e-6, `${value} != ${b[axis]}`));
const projectWith = (type = 'linear', curve, formatId = 'bedrock_entity') =>
  new CubeBricksProject({
    formatId,
    groups: [new Group({ uid: 'g', name: 'g' })],
    outliner: ['g'],
    animations: [
      {
        uid: 'clip',
        name: 'test',
        fps: 24,
        length: 24,
        tracks: {
          g: {
            position: [
              { frame: 0, value: [2, 3, 4] },
              { frame: 24, value: [12, 7, -2] }
            ],
            transitions: { position: [{ from: 0, to: 24, type, ...(curve ? { curve } : {}) }] }
          }
        }
      }
    ]
  });
const project = projectWith(),
  clip = project.animations[0];
assert.equal(setAnimationKeyDifference(clip, 'g', 'position', 0, true), true);
assert.deepEqual(clip.tracks.g.position[0].pre, [2, 3, 4]);
assert.equal(setAnimationKeyDifference(clip, 'g', 'position', 0, true), false);
setAnimationKey(clip, 'g', 'position', 0, [8, 9, 10], { keySide: 'pre' });
assert.deepEqual(keyedChannel(clip, 'g', 'position', 0, 'pre'), [8, 9, 10]);
assert.deepEqual(keyedChannel(clip, 'g', 'position', 0), [2, 3, 4]);
const sampler = createAnimationPoseSampler(),
  map = new Map([['g', { position: { frame: 0, side: 'pre' } }]]);
near(sampler.sample(project, clip, 'g', 0).position, [2, 3, 4]);
near(sampler.sample(project, clip, 'g', 0, 0, { keySides: map }).position, [8, 9, 10]);
near(sampler.sample(project, clip, 'g', 0).position, [2, 3, 4]);
assert.equal(setAnimationKeyDifference(clip, 'g', 'position', 0, false), true);
assert.deepEqual(clip.tracks.g.position[0].value, [8, 9, 10]);
assert.ok(!clip.tracks.g.position[0].pre, 'collapse retains incoming values');

const variants = [
  'linear',
  'hold',
  'easeinquad',
  'easeinoutbounce',
  'catmullrom',
  createFunctionCurve(),
  setDrawingDefinition(setDrawingMode(createFunctionCurve(), 'bezier'), 0, {
    handles: [
      [0.15, 0.7],
      [0.8, -0.3]
    ]
  })
];
let probes = 0;
for (const formatId of ['bedrock_entity', 'modded_entity'])
  for (const variant of variants) {
    const p = projectWith(
      typeof variant === 'string' ? variant : 'custom',
      typeof variant === 'object' ? variant : undefined,
      formatId
    );
    const c = p.animations[0],
      before = structuredClone(c),
      reader = createAnimationPoseSampler();
    const baseline = [...reader.sample(p, c, 'g', 9).position],
      moved = baseline.map((value) => value + 2);
    // Compare with an explicit stationary insertion followed by an endpoint edit.
    const expected = structuredClone(c);
    insertAnimationKey(expected, 'g', 'position', 9, baseline, animationCurveOptions(p));
    setAnimationKey(expected, 'g', 'position', 9, moved, animationCurveOptions(p));
    recordAnimationKey(c, 'g', 'position', 9, moved, { baseline, curveOptions: animationCurveOptions(p) });
    assert.deepEqual(
      c.tracks.g.transitions,
      expected.tracks.g.transitions,
      'recording splits at the original pose before moving'
    );
    assert.deepEqual(c.tracks.g.position.find((key) => key.frame === 9).value, moved);

    const split = structuredClone(before),
      preview = createAnimationPoseSampler();
    recordAnimationKey(split, 'g', 'position', 9, moved, {
      baseline,
      side: 'post',
      separate: true,
      curveOptions: animationCurveOptions(p)
    });
    const middle = split.tracks.g.position.find((key) => key.frame === 9);
    near(middle.pre, baseline);
    near(middle.value, moved);
    for (const frame of [0, 1, 5, 8.5]) {
      near(preview.sample(p, split, 'g', frame).position, reader.sample(p, before, 'g', frame).position);
      probes++;
    }
    const oldPost = [...middle.value];
    recordAnimationKey(
      split,
      'g',
      'position',
      9,
      baseline.map((value) => value - 1),
      { baseline, side: 'pre', curveOptions: animationCurveOptions(p) }
    );
    near(middle.value, oldPost);
  }

const dynamic = projectWith(),
  dynamicClip = dynamic.animations[0];
setAnimationKeyDifference(dynamicClip, 'g', 'position', 0, true);
setAnimationKey(dynamicClip, 'g', 'position', 0, ['q.anim_time+5', 2, 3], { keySide: 'pre' });
setAnimationKey(dynamicClip, 'g', 'position', 0, [9, 8, 7]);
for (const restored of [
  new CubeBricksProject(JSON.parse(dynamic.serialize())),
  importBlockbench(exportBlockbench(dynamic))
]) {
  assert.deepEqual(restored.animations[0].tracks.g.position[0].pre, ['q.anim_time+5', 2, 3]);
  assert.deepEqual(restored.animations[0].tracks.g.position[0].value, [9, 8, 7]);
}
const native = exportBedrockAnimations(dynamic.animations, new Map([['g', 'g']]), 'test');
const imported = importBedrockAnimations(native, dynamic, new Map([['g', 'g']]))[0];
const importedSampler = createAnimationPoseSampler();
near(importedSampler.sample(dynamic, imported, 'g', 0).position, [9, 8, 7]);
near(importedSampler.sample(dynamic, imported, 'g', 0, 0, { keySides: map }).position, [5, 2, 3]);

// Disabled difference data survives project persistence and clipboard paths,
// but must not participate in runtime sampling or native animation output.
const cached = projectWith(),
  cachedClip = cached.animations[0],
  cachedKey = cachedClip.tracks.g.position[0];
setAnimationKeyDifference(cachedClip, 'g', 'position', 0, true);
Object.assign(cachedKey, {
  pre: [4, 5, 6],
  uniformPre: true,
  uniformPreFactors: [1, 2, 3],
  value: ['v.post + 3', 'v.post + 4', 'v.post + 5'],
  uniform: true,
  uniformFactors: [1, -1, 2]
});
const sides = structuredClone(cachedKey);
setAnimationKeyDifference(cachedClip, 'g', 'position', 0, false);
assert.deepEqual(cachedKey.value, sides.pre);
assert.equal(cachedKey.pre, undefined);
assert.equal(setAnimationKeyDifference(cachedClip, 'g', 'position', 0, false), false);
assert.ok(
  !JSON.stringify(exportBedrockAnimations(cached.animations, new Map([['g', 'g']]))).includes('v.post'),
  'disabled expressions are not exported'
);
const copied = copyAnimationKeys(cached, cachedClip, [{ uid: 'g', channel: 'position', frame: 0 }]).groups[0].channels
  .position.keys[0];
assert.deepEqual(copied.inactivePost, cachedKey.inactivePost);
for (const restored of [
  new CubeBricksProject(JSON.parse(cached.serialize())),
  importBlockbench(exportBlockbench(cached))
]) {
  const clip = restored.animations[0],
    key = clip.tracks.g.position[0];
  assert.equal(key.pre, undefined, 'saving does not re-enable the difference');
  setAnimationKeyDifference(clip, 'g', 'position', 0, true);
  assert.deepEqual(key, sides, 'both sides and uniform factors are restored after reopening');
}
const mirrored = mirrorAnimationKey(cachedKey, [-1, 1, 1]);
const mirroredClip = { tracks: { g: { position: [mirrored] } } };
setAnimationKeyDifference(mirroredClip, 'g', 'position', 0, true);
assert.deepEqual(mirrored, mirrorAnimationKey(sides, [-1, 1, 1]), 'mirroring also transforms the retained side');
setAnimationKey(cachedClip, 'g', 'position', 0, [20, 21, 22]);
setAnimationKeyDifference(cachedClip, 'g', 'position', 0, true);
assert.deepEqual(cachedKey.pre, [20, 21, 22], 'ordinary edits remain the incoming side when re-enabled');
assert.deepEqual(cachedKey.value, sides.value, 'ordinary edits retain the cached outgoing side');
console.log(
  `Key sides: UI/native sampling isolation, independent writes, stationary easing splits, Alt post recording (${probes} incoming probes), Molang and save/export roundtrips passed.`
);
