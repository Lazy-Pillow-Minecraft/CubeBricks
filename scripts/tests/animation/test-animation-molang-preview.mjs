import assert from 'node:assert/strict';
import { CubeBricksProject, Group } from '../../../src/model.js';
import { setTransition } from '../../../src/animation/keys/transitions.js';
import { createAnimationPoseSampler } from '../../../src/animation/preview/pose-sampler.js';
import {
  canPreviewExportedMolang,
  createExportedMolangClip,
  createMolangPreviewCache
} from '../../../src/animation/molang/molang-preview.js';
import { transitionCurveData } from '../../../src/animation/ui/easing-curve.js';

const key = (frame, value, pre) => ({ frame, value, ...(pre ? { pre } : {}) });
const project = new CubeBricksProject({
  formatId: 'bedrock_entity',
  groups: [new Group({ uid: 'bone', name: 'bone' })],
  outliner: ['bone'],
  animations: [
    {
      uid: 'preview-test',
      name: 'preview',
      fps: 30,
      length: 60,
      tracks: {
        bone: {
          position: [key(0, [3, -4, 2]), key(15, ['q.anim_time+10', 8, -7], [5, 7, -9]), key(60, [-2, 6, 3])],
          rotation: [key(0, [-10, 20, 30]), key(15, [100, -50, 15]), key(60, [-80, 45, 90])],
          scale: [key(0, [1, 2, 3]), key(15, [2, 4, 1]), key(60, [0.5, 1, 2])]
        }
      }
    }
  ]
});
const clip = project.animations[0];
for (const [channel, types] of Object.entries({
  position: ['easeinoutback', 'easeoutelastic'],
  rotation: ['easeinoutcubic', 'hold'],
  scale: ['catmullrom', 'linear']
})) {
  types.forEach((type, index) =>
    setTransition(clip.tracks.bone, channel, index ? 15 : 0, index ? 60 : 15, {
      type,
      args: type.endsWith('elastic') ? [5] : []
    })
  );
}
assert.equal(canPreviewExportedMolang(project), true);
assert.equal(canPreviewExportedMolang({ formatId: 'bedrock_entity', formatData: { geckoLib: true } }), false);
for (const formatId of ['java_block_item', 'modded_entity', 'geckolib_animated_model'])
  assert.equal(canPreviewExportedMolang({ formatId }), false);
const snapshot = JSON.stringify(project),
  converted = createExportedMolangClip(clip);
assert.equal(converted.uid, clip.uid, 'Molang random seed and diagnostic locations retain their animation ID');
assert.ok(
  converted.tracks.bone.position.some((key) =>
    [...key.value, ...(key.pre || [])].some((value) => typeof value === 'string' && value.includes('query.anim_time'))
  ),
  'preview contains actual generated endpoint programs'
);
assert.ok(
  converted.tracks.bone.transitions.position.every((segment) => segment.type === 'linear'),
  'generated endpoint programs are sampled through native linear interpolation'
);
const builtin = createAnimationPoseSampler(),
  molang = createAnimationPoseSampler();
for (const frame of [0, 1e-8, 1, 7.5, 14.9999, 15, 16, 30, 59.9999, 60]) {
  const expected = builtin.sample(project, clip, 'bone', frame),
    actual = molang.sample(project, converted, 'bone', frame);
  for (const channel of ['position', 'scale', 'rotation'])
    for (let axis = 0; axis < 3; axis++)
      assert.ok(
        Math.abs(actual[channel][axis] - expected[channel][axis]) < 2e-6,
        `${channel}/${axis} mismatch at ${frame}`
      );
}
assert.equal(molang.diagnostics().length, 0);
const compilations = molang.runtime.stats.compilations;
molang.sample(project, converted, 'bone', 3);
molang.sample(project, converted, 'bone', 4);
assert.equal(molang.runtime.stats.compilations, compilations, 'playback reuses compiled Molang programs');
const selection = { uid: 'bone', channel: 'position', from: 0, to: 15 };
const chart = transitionCurveData(clip, selection, project, { molangClip: converted });
assert.equal(chart.actual, true);
assert.equal(chart.series.length, 3, 'actual-result graph shows all three evaluated axes');
for (let axis = 0; axis < 3; axis++)
  assert.ok(
    Math.abs(chart.series[axis].points[128][1] - molang.sample(project, converted, 'bone', 7.5).position[axis]) < 2e-6
  );
assert.equal(JSON.stringify(project), snapshot, 'neither conversion nor sampling rewrites the source project');
const cache = createMolangPreviewCache(),
  first = cache.get(clip, 1);
assert.equal(first.error, null);
assert.equal(cache.get(clip, 1), first);
setTransition(clip.tracks.bone, 'position', 0, 15, { type: 'easeoutquad', args: [] });
assert.notEqual(cache.get(clip, 2).clip, first.clip, 'an edited curve invalidates only the disposable export');
clip.tracks.bone.position[0].value[0] = 'return (';
const failed = cache.get(clip, 3);
assert.ok(failed.error && !failed.clip, 'a failed conversion is reported instead of pretending to use Molang');
assert.equal(cache.get(clip, 3), failed, 'a failed conversion is not retried each frame');
clip.tracks.bone.position[0].value[0] = 3;
assert.equal(cache.get(clip, 4).error, null, 'a corrected expression can be previewed again');
console.log(
  'Exported Molang preview: signs, independent sides, native interpolation, actual curves, cache reuse and source isolation passed.'
);
