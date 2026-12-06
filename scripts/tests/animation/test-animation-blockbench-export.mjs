import assert from 'node:assert/strict';
import { CubeBricksProject, Group, exportBlockbench, importBlockbench } from '../../../src/model.js';
import { createAnimationPoseSampler } from '../../../src/animation/preview/pose-sampler.js';
import { MolangRuntime } from '../../../src/common/molang/runtime.js';
import { EASING_TYPES } from '../../../src/animation/curves/easing.js';
import { createFunctionCurve } from '../../../src/animation/curves/function-curve.js';
import { setDrawingMode, setDrawingDefinition } from '../../../src/animation/curves/drawing-curve.js';
import { installedBlockbenchRuntime } from './support/blockbench-runtime.mjs';
import {
  portableMolangSource,
  blockbenchMolangSource,
  geckoMolangSource
} from '../../../src/animation/io/molang-source.js';

// Use the installed BB interpreter and its legacy-axis migration when available.
// No BB implementation is vendored or shipped with CubeBricks.
const bbRuntime = installedBlockbenchRuntime();
assert.equal(portableMolangSource('.5 + 1e-7 + v.num_1e2'), '0.5 + 0.0000001 + v.num_1e2');
assert.equal(portableMolangSource("temp.s='x.5';return -.5;"), "temp.s='x.5';return -0.5;");
assert.equal(blockbenchMolangSource('q.anim_time <= .5 ? 1 : -1'), 'return (q.anim_time <= 0.5 ? 1 : -1);');
const conservative = geckoMolangSource('q.anim_time < 1-.5 ? 2 : (q.anim_time < 2 ? 3 : 4)');
assert.ok(conservative.includes('(1-0.5)'), 'Gecko receives explicit arithmetic/comparison precedence');
for (const expression of ['10+(10==30?2:30-10)*0.4375', '10+(10==10?2:30-10)*0.4375', '0?5', '1?5']) {
  const runtime = new MolangRuntime();
  assert.equal(
    runtime.evaluate(geckoMolangSource(expression)),
    runtime.evaluate(expression),
    'constant ternary sides retain their positions'
  );
}

// Reproduce BB's standard two-data-point / linear playback contract, without
// importing any CB connector fields or using CB's transition sampler.
function standardSample(keys, channel, seconds, legacy) {
  if (bbRuntime && legacy) {
    keys = bbRuntime.keys(keys);
    legacy = false;
  }
  keys = keys.filter((key) => key.channel === channel).sort((a, b) => a.time - b.time);
  if (!keys.length) return [0, 0, 0];
  const engine = new MolangRuntime({ queries: { anim_time: seconds } });
  const point = (key, outgoing) => {
    const p = outgoing ? key.data_points.at(-1) : key.data_points[0];
    return ['x', 'y', 'z'].map((axis, i) => {
      const v = bbRuntime ? bbRuntime.evaluate(p[axis], seconds) : engine.evaluate(p[axis]);
      return legacy && channel !== 'scale' && (i === 0 || (channel === 'rotation' && i === 1)) ? -v : v;
    });
  };
  if (seconds < keys[0].time) return point(keys[0], false);
  for (let i = 0; i < keys.length; i++) {
    if (Math.abs(seconds - keys[i].time) < 1e-12) return point(keys[i], false);
    if (!keys[i + 1]) return point(keys[i], true);
    if (seconds < keys[i + 1].time) {
      assert.equal(keys[i].interpolation, 'linear');
      const a = point(keys[i], true),
        b = point(keys[i + 1], false),
        u = (seconds - keys[i].time) / (keys[i + 1].time - keys[i].time);
      return a.map((v, axis) => v + (b[axis] - v) * u);
    }
  }
}

// Non-integral timestamps, mixed splines/steps and comparison-bearing endpoint
// programs reproduce the door animation regression without user geometry.
const door = new CubeBricksProject({
  formatId: 'bedrock_entity',
  groups: [new Group({ uid: 'door', name: 'door' })],
  outliner: ['door'],
  animations: [
    {
      name: 'door',
      fps: 24,
      length: 91,
      tracks: {
        door: {
          position: [0, 39, 42, 88, 91].map((frame, index) => ({
            frame,
            value: [
              [0, 0, 0],
              [0, 0, 0],
              [1, 0, 0],
              [-29, 0, 0],
              [-28, 0, 0]
            ][index]
          })),
          transitions: {
            position: [
              { from: 0, to: 39, type: 'linear' },
              { from: 39, to: 42, type: 'catmullrom' },
              { from: 42, to: 88, type: 'step', args: [40] },
              { from: 88, to: 91, type: 'easeinbounce' }
            ]
          }
        }
      }
    }
  ]
});
const doorClip = door.animations[0],
  doorSampler = createAnimationPoseSampler();
const doorKeys = exportBlockbench(door).animations[0].animators.door.keyframes;
for (let frame = 0; frame <= 91.125; frame += 0.125) {
  const expected = doorSampler.sample(door, doorClip, 'door', frame).position;
  standardSample(doorKeys, 'position', frame / 24, true).forEach((value, axis) => {
    assert.ok(Math.abs(value - expected[axis]) < 0.000001, `door ${frame}/${axis}: ${value} != ${expected[axis]}`);
  });
}
let count = 0;
for (const formatId of ['bedrock_entity', 'modded_entity']) {
  const variants = EASING_TYPES.map((type) => ({ type }));
  variants.push({ type: 'custom', curve: { ...createFunctionCurve(), sharedExpression: 'math.pow(x,2)' } });
  for (const mode of ['bezier', 'curve'])
    variants.push({
      type: 'custom',
      curve: setDrawingDefinition(
        setDrawingMode({ version: 2 }, mode),
        0,
        mode === 'bezier'
          ? {
              handles: [
                [0.1, 1.3],
                [0.8, -0.6]
              ]
            }
          : {
              points: [
                [0, 0],
                [0.3, -0.5],
                [0.67, 0.8],
                [1, 0]
              ]
            }
      )
    });
  for (const variant of variants) {
    const project = new CubeBricksProject({
      formatId,
      groups: [new Group({ uid: 'bone', name: 'bone' })],
      outliner: ['bone'],
      animations: [
        {
          uid: 'test',
          name: 'test',
          fps: 24,
          length: 48,
          tracks: {
            bone: {
              position: [
                { frame: 0, value: [2, 3, 4] },
                { frame: 24, value: [12, -3, 4] },
                { frame: 48, value: [1, 2, 3] }
              ],
              rotation: [
                { frame: 0, value: ['q.anim_time*30', 4, 0], uniform: true, uniformFactors: [1, -1, 1] },
                { frame: 24, value: [90, 8, 't.a=2;return t.a;'] }
              ],
              scale: [
                { frame: 0, value: ['q.anim_time+1', 0, 0], uniform: true },
                { frame: 24, value: ['q.anim_time+2', 0, 0], uniform: true }
              ],
              transitions: {
                position: [
                  { from: 0, to: 24, ...variant },
                  { from: 24, to: 48, type: 'easeoutback' }
                ]
              }
            }
          }
        }
      ]
    });
    const document = exportBlockbench(project),
      clip = project.animations[0],
      sampler = createAnimationPoseSampler();
    const keys = JSON.parse(JSON.stringify(document.animations[0].animators.bone.keyframes));
    assert.ok(!JSON.stringify(keys).includes('key_frame_lerp_time'), 'BB expressions use supported animation time');
    for (const seconds of [0, 0.07, 0.2, 0.499, 0.7, 0.99, 1, 1.1, 1.7, 2])
      for (const channel of ['position', 'rotation', 'scale']) {
        const expected = sampler.sample(project, clip, 'bone', seconds * 24)[channel];
        standardSample(keys, channel, seconds, true).forEach((value, axis) => {
          assert.ok(
            Math.abs(value - expected[axis]) < 1e-6,
            `${formatId} ${variant.type}/${variant.curve?.editorMode} ${seconds} ${channel}/${axis}: ${value} != ${expected[axis]}`
          );
          count++;
        });
      }
    const restored = importBlockbench(document);
    assert.deepEqual(
      restored.animations[0].tracks.bone.transitions,
      clip.tracks.bone.transitions,
      'unchanged CB files restore editable curves'
    );
  }
}
const legacy = {
  meta: { format_version: '4.10', model_format: 'bedrock' },
  elements: [],
  outliner: [{ uuid: 'bone', name: 'bone', children: [] }],
  animations: [
    {
      name: 'legacy',
      length: 1,
      animators: {
        bone: { type: 'bone', keyframes: [{ channel: 'rotation', time: 0, data_points: [{ x: 10, y: 20, z: 30 }] }] }
      }
    }
  ]
};
assert.deepEqual(importBlockbench(legacy).animations[0].tracks.bone.rotation[0].value, [-10, -20, 30]);
legacy.meta.format_version = '5.0';
assert.deepEqual(importBlockbench(legacy).animations[0].tracks.bone.rotation[0].value, [10, 20, 30]);
console.log(
  `BBmodel standard fields: ${count} samples and door regression match; ${bbRuntime ? 'installed BB parser + real axis upgrade' : 'portable output contracts (BB not installed)'}; editable roundtrip passed.`
);
