import assert from 'node:assert/strict';
import { CubeBricksProject, Group, exportBlockbench, importBlockbench } from '../../../src/model.js';
import { importBedrockAnimations, exportBedrockAnimations } from '../../../src/animation/io/bedrock.js';
import { createAnimationPoseSampler } from '../../../src/animation/preview/pose-sampler.js';
import { setAnimationFps } from '../../../src/animation/preview/playback.js';

const near = (actual, expected) =>
  actual.forEach((n, i) => assert.ok(Math.abs(n - expected[i]) < 1e-8, `${actual} != ${expected}`));
const project = new CubeBricksProject({
  formatId: 'bedrock_entity',
  groups: ['a', 'b', 'c'].map((uid) => new Group({ uid, name: uid, children: [] })),
  outliner: ['a', 'b', 'c']
});
const names = new Map(project.groups.map((group) => [group.uid, group.name]));
const source = {
  format_version: '1.8.0',
  animations: {
    'animation.test.expressions': {
      loop: true,
      animation_length: 2,
      bones: {
        a: {
          position: {
            '0': ['q.anim_time', 'q.key_frame_lerp_time', 'math.sin(q.anim_time*180)'],
            '1': ['q.anim_time', 'q.key_frame_lerp_time', 'math.sin(q.anim_time*180)']
          },
          rotation: { '0': [0, 0, 0], '1': { pre: [90, 0, 0], post: [180, 0, 0] } },
          scale: 'math.random(1,2)'
        },
        b: { position: ['v.counter=v.counter+1; return v.counter;', 3, 0] },
        c: { position: 'q.anim_time', rotation: 'q.anim_time' }
      }
    }
  }
};
const clip = importBedrockAnimations(source, project, names)[0];
project.animations = [clip];
const sampler = createAnimationPoseSampler();
const original = JSON.stringify(project);
const a = sampler.sample(project, clip, 'a', 12);
near(a.position, [-0.5, 0.5, 1]);
near(a.rotation, [-45, 0, 0]);
assert.ok(a.scale[0] >= 1 && a.scale[0] < 2);
assert.ok(
  a.scale.every((value) => value === a.scale[0]),
  'scalar random scale is evaluated once, not once per axis'
);
near(sampler.sample(project, clip, 'b', 12).position, [-1, 3, 0]);
near(sampler.sample(project, clip, 'c', 12).position, [-0.5, 0.5, 0.5]);
near(sampler.sample(project, clip, 'c', 12).rotation, [-0.5, -0.5, 0.5]);
const stats = { ...sampler.runtime.stats };
assert.equal(sampler.sample(project, clip, 'a', 12), a);
assert.deepEqual(sampler.runtime.stats, stats, 'redraws and other consumers share one evaluated frame');
near(sampler.sample(project, clip, 'b', 12, 1).position, [-1, 3, 0]);
near(sampler.sample(project, clip, 'b', 18, 1, { playing: true, serial: 1, deltaTime: 0.25 }).position, [-2, 3, 0]);
assert.equal(sampler.runtime.stats.compilations, stats.compilations);
near(sampler.sample(project, clip, 'b', 6, 1).position, [-1, 3, 0], 'seeking resets preview variables');
const randomAfterSeek = sampler.sample(project, clip, 'a', 12, 1).scale[0];
assert.equal(randomAfterSeek, a.scale[0], 'scrubbing to the same frame has stable random results');
assert.equal(JSON.stringify(project), original, 'preview never bakes expression results into the project');
assert.deepEqual(JSON.parse(JSON.stringify(exportBedrockAnimations([clip], names))), source);
const bb = exportBlockbench(project),
  restored = importBlockbench(bb);
assert.deepEqual(
  JSON.parse(JSON.stringify(exportBedrockAnimations(restored.animations, names))),
  source,
  'uniform flags and expressions survive BBmodel interchange without changing source syntax'
);
setAnimationFps(clip, 48);
near(sampler.sample(project, clip, 'a', 24, 2).position, [-0.5, 0.5, 1]);
assert.equal(
  sampler.sample(project, clip, 'a', 24, 2).scale[0],
  a.scale[0],
  'FPS changes keep random sampling at the same actual time'
);

const weighted = importBedrockAnimations(
  {
    animations: {
      weighted: {
        blend_weight: 'q.anim_time',
        anim_time_update: 'q.anim_time+q.delta_time*2',
        bones: { a: { position: [4, 0, 0], scale: 3 } }
      }
    }
  },
  project,
  names
)[0];
weighted.length = 48;
near(sampler.sample(project, weighted, 'a', 12).position, [-2, 0, 0]);
near(sampler.sample(project, weighted, 'a', 12).scale, [2, 2, 2]);
near(
  sampler.keyValue('a', 'position', [-3, 0, 0]),
  [-6, 0, 0],
  'editing displayed poses compensates for the animation weight'
);
near(sampler.keyValue('a', 'scale', [3, 3, 3]), [5, 5, 5]);
assert.equal(
  sampler.advance(weighted, 0, 0.25, 0.25).frame,
  12,
  'native time-update expressions control animation time'
);
const missing = importBedrockAnimations(
  { animations: { missing: { bones: { a: { position: ['q.game_only', 7, 8] } } } } },
  project,
  names
)[0];
near(sampler.sample(project, missing, 'a', 0).position, [0, 7, 8]);
assert.ok(sampler.diagnostics().some((issue) => issue.detail === 'query.game_only'));
missing.tracks.a.position[0].value[0] = 'math.sin(q.anim_time)';
sampler.sample(project, missing, 'a', 0, 1);
assert.equal(sampler.diagnostics().length, 0, 'correcting a source clears stale expression diagnostics');
const second = new CubeBricksProject(JSON.parse(original));
near(sampler.sample(second, clip, 'b', 0).position, [-1, 3, 0], 'projects have isolated preview variable state');
console.log(
  'Animation Molang: seconds, pre/post, lerp queries, uniform values, frame caching, isolation, clocks, blending and lossless exports passed.'
);
