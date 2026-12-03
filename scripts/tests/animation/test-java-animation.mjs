import assert from 'node:assert/strict';
import { CubeBricksProject, Group, exportBlockbench, importBlockbench } from '../../../src/model.js';
import { animationCurveOptions, animationUsesMolang } from '../../../src/common/core/animation-format.js';
import {
  setDrawingMode,
  setDrawingDefinition,
  setDrawingShared,
  setDrawingSettings,
  drawingDefinition,
  sampleDrawing
} from '../../../src/animation/curves/drawing-curve.js';
import { createAnimationPoseSampler } from '../../../src/animation/preview/pose-sampler.js';
import { transitionCurveData } from '../../../src/animation/ui/easing-curve.js';
import { createSamplingPlan } from '../../../src/animation/preview/sampling-plan.js';
import { insertAnimationKey } from '../../../src/animation/keys/insert-key.js';
import { importBedrockAnimations } from '../../../src/animation/io/bedrock.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, `${a} != ${b}`);
for (const mode of ['bezier', 'curve'])
  for (const shared of [true, false]) {
    let curve = setDrawingMode({ version: 2 }, mode);
    curve = setDrawingDefinition(
      curve,
      0,
      mode === 'bezier'
        ? {
            handles: [
              [0.1, 1.2],
              [0.8, -0.6]
            ]
          }
        : {
            points: [
              [0, 0],
              [0.2, -0.6],
              [0.55, 0.9],
              [0.8, -0.4],
              [1, 0]
            ]
          }
    );
    curve = setDrawingSettings(curve, { order: 1, tolerance: 100 });
    if (!shared)
      curve = setDrawingShared(curve, false, [
        [2, 1, 5],
        [12, -3, 5]
      ]);
    const project = new CubeBricksProject({
      formatId: 'modded_entity',
      groups: [new Group({ uid: 'rig', name: 'rig' })],
      outliner: ['rig'],
      animations: [
        {
          uid: 'native',
          name: 'native',
          fps: 24,
          length: 24,
          tracks: {
            rig: {
              position: [
                { frame: 0, value: [2, 1, 5] },
                { frame: 24, value: [12, -3, 5] }
              ],
              transitions: { position: [{ from: 0, to: 24, type: 'custom', curve }] }
            }
          }
        }
      ]
    });
    const clip = project.animations[0],
      sampler = createAnimationPoseSampler();
    assert.equal(animationUsesMolang(project), true);
    createSamplingPlan(project, clip, 0, () => {
      throw Error('Native sampling must not compile Molang or fit curves');
    });
    const expected = (u) =>
      [2, 1, 5].map((value, axis) => {
        const span = [10, -4, 0][axis];
        return value + span * u + sampleDrawing(drawingDefinition(curve, axis), mode, u) * (shared ? span : 1);
      });
    for (const u of [0, 0.07, 0.2, 0.49, 0.7, 0.99, 1])
      sampler.sample(project, clip, 'rig', u * 24).position.forEach((value, axis) => near(value, expected(u)[axis]));
    assert.equal(sampler.runtime, null, 'Java playback does not create a Molang runtime');
    const plot = transitionCurveData(clip, { uid: 'rig', channel: 'position', from: 0, to: 24 }, project);
    assert.deepEqual(plot.fitted, []);
    assert.deepEqual(plot.fits, []);
    const cutValue = sampler.sample(project, clip, 'rig', 9).position;
    insertAnimationKey(clip, 'rig', 'position', 9, cutValue, animationCurveOptions(project));
    assert.ok(
      clip.tracks.rig.transitions.position.every((segment) => !segment.curve.expressions),
      'native slices retain analytic recipes'
    );
    for (const u of [0.1, 0.3, 0.5, 0.8])
      sampler.sample(project, clip, 'rig', u * 24, 1).position.forEach((value, axis) => near(value, expected(u)[axis]));
    for (const restored of [
      new CubeBricksProject(JSON.parse(project.serialize())),
      importBlockbench(exportBlockbench(project))
    ]) {
      const restoredSampler = createAnimationPoseSampler();
      for (const u of [0.17, 0.61, 0.93])
        restoredSampler
          .sample(restored, restored.animations[0], 'rig', u * 24)
          .position.forEach((value, axis) => near(value, expected(u)[axis]));
    }
  }
const importedProject = new CubeBricksProject({
  formatId: 'modded_entity',
  groups: [new Group({ uid: 'rig', name: 'rig' })],
  outliner: ['rig']
});
const [imported] = importBedrockAnimations(
  {
    animations: {
      'animation.test.json': {
        loop: true,
        animation_length: 1,
        bones: {
          rig: { position: { '0': [0, 0, 0], '1': { vector: [8, 0, 0], easing: 'easeinquad' } } }
        }
      }
    }
  },
  importedProject,
  new Map([['rig', 'rig']])
);
assert.ok(imported);
const importedSampler = createAnimationPoseSampler();
near(importedSampler.sample(importedProject, imported, 'rig', imported.fps / 2).position[0], -2);
assert.equal(importedSampler.runtime, null, 'JSON imports retain numeric easing without Molang');
const dynamicProject = new CubeBricksProject({
  formatId: 'bedrock_entity',
  groups: [new Group({ uid: 'rig', name: 'rig' })],
  outliner: ['rig'],
  animations: [
    {
      uid: 'dynamic',
      fps: 24,
      length: 24,
      tracks: { rig: { position: [{ frame: 0, value: ['q.anim_time+1', 0, 0] }] } }
    }
  ]
});
const dynamicSampler = createAnimationPoseSampler(),
  dynamicClip = dynamicProject.animations[0];
near(dynamicSampler.sample(dynamicProject, dynamicClip, 'rig', 0).position[0], 1);
assert.ok(dynamicSampler.runtime);
dynamicProject.formatId = 'modded_entity';
near(dynamicSampler.sample(dynamicProject, dynamicClip, 'rig', 0).position[0], 1);
assert.ok(dynamicSampler.runtime, 'Java retains expression keyframes');
dynamicProject.formatId = 'bedrock_entity';
near(dynamicSampler.sample(dynamicProject, dynamicClip, 'rig', 0).position[0], 1);
console.log(
  'Java entity animations: exact native curves, lazy expression evaluation, analytic cuts, JSON import and project/BBmodel roundtrips passed.'
);
