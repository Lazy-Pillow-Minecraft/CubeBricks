import assert from 'node:assert/strict';
import { CubeBricksProject, Group } from '../../../src/model.js';
import { EASING_TYPES, easingArgument } from '../../../src/animation/curves/easing.js';
import { channelTransitions, setTransition } from '../../../src/animation/keys/transitions.js';
import { sampleGroup, setAnimationKey } from '../../../src/animation/model.js';
import { insertAnimationKey } from '../../../src/animation/keys/insert-key.js';
import { exportBedrockAnimations, importBedrockAnimations } from '../../../src/animation/io/bedrock.js';
import { exportBlockbenchAnimations, importBlockbenchAnimations } from '../../../src/animation/io/blockbench.js';
import { createAnimationPoseSampler } from '../../../src/animation/preview/pose-sampler.js';
import { transitionCurveData } from '../../../src/animation/ui/easing-curve.js';
import {
  copyAnimationTransition,
  pasteAnimationTransitions,
  planAnimationTransitionPaste
} from '../../../src/animation/keys/transition-clipboard.js';
import { AppLanguage, translateUiKey } from '../../../src/common/config/app-config.js';

const make = () =>
  new CubeBricksProject({
    formatId: 'bedrock_entity',
    groups: [new Group({ uid: 'a', name: 'a' })],
    outliner: ['a'],
    animations: [
      {
        uid: 'clip',
        name: 'clip',
        fps: 24,
        length: 24,
        tracks: {
          a: {
            position: [
              { frame: 0, value: [-3, 0, 8] },
              { frame: 24, value: [17, 6, -2] }
            ]
          }
        }
      }
    ]
  });
const near = (a, b, label) =>
  a.forEach((value, axis) =>
    assert.ok(Math.abs(value - b[axis]) < 3e-6, `${label}, axis ${axis}: ${value} != ${b[axis]}`)
  );
const times = Array.from({ length: 121 }, (_, i) => i * 0.2);
const sample = (clip, frame) => sampleGroup(clip, 'a', frame).position;
const names = new Map([['a', 'a']]);
for (const type of EASING_TYPES) {
  const project = make(),
    clip = project.animations[0];
  setTransition(clip.tracks.a, 'position', 0, 24, {
    type,
    args: [easingArgument(type)?.value].filter((value) => value !== undefined)
  });
  const expected = times.map((frame) => sample(clip, frame));
  const value = sample(clip, 9.5);
  assert.equal(insertAnimationKey(clip, 'a', 'position', 9.5, value), true);
  const segments = channelTransitions(clip.tracks.a, 'position');
  assert.equal(segments.length, 2);
  if (type === 'linear')
    assert.deepEqual(
      segments.map((segment) => segment.type),
      ['linear', 'linear']
    );
  if (type === 'hold')
    assert.deepEqual(
      segments.map((segment) => segment.type),
      ['linear', 'hold']
    );
  for (const [index, frame] of times.entries()) near(sample(clip, frame), expected[index], `${type} split ${frame}`);
  const baseline = JSON.stringify(clip);
  assert.equal(insertAnimationKey(clip, 'a', 'position', 9.5, [0, 0, 0]), false);
  assert.equal(JSON.stringify(clip), baseline, 'existing keys are selected, never overwritten by +');
  // Export must consume analytic custom curves rather than emitting an unknown easing.
  for (const gecko of [false, true]) {
    const exported = exportBedrockAnimations([clip], names, 'test', { gecko });
    assert.ok(!JSON.stringify(exported).includes('"custom"'));
    const restored = importBedrockAnimations(exported, project, names)[0],
      sampler = createAnimationPoseSampler();
    for (const frame of [0, 1, 5, 9.5, 10, 17, 23.9, 24])
      near(
        sampler.sample(project, restored, 'a', frame).position,
        sample(clip, frame),
        `${type} native export gecko=${gecko} frame=${frame}`
      );
    assert.deepEqual(sampler.diagnostics(), []);
  }
}

const project = make(),
  clip = project.animations[0];
setTransition(clip.tracks.a, 'position', 0, 24, { type: 'easeoutelastic', args: [4] });
for (const frame of [8, 16, 4, 12, 20, 2, 6, 10, 14, 18, 22]) {
  const expected = times.map((frame) => sample(clip, frame));
  insertAnimationKey(clip, 'a', 'position', frame, sample(clip, frame));
  times.forEach((frame, index) => near(sample(clip, frame), expected[index], `repeated split ${frame}`));
}
assert.ok(
  channelTransitions(clip.tracks.a, 'position').every((segment) => segment.curve.source.type !== 'custom'),
  'numeric splits keep a flat source recipe'
);
exportBedrockAnimations([clip], names);
const restored = new CubeBricksProject(JSON.parse(project.serialize()));
times.forEach((frame) => near(sample(restored.animations[0], frame), sample(clip, frame), `cbmodel ${frame}`));
const bb = exportBlockbenchAnimations([clip], project.groups);
const fromBb = importBlockbenchAnimations(bb, project.groups)[0];
times.forEach((frame) => near(sample(fromBb, frame), sample(clip, frame), `bbmodel ${frame}`));
const selection = { clipUid: clip.uid, uid: 'a', channel: 'position', from: 0, to: 2 };
const chart = transitionCurveData(clip, selection, project);
assert.ok(
  chart &&
    !chart.unavailable &&
    chart.series.length === 3 &&
    chart.series.every((line) => line.points.every((point) => point.every(Number.isFinite)))
);
const packet = copyAnimationTransition(clip, [selection]);
pasteAnimationTransitions(clip, planAnimationTransitionPaste(clip, packet, [{ ...selection, from: 2, to: 4 }]));
assert.equal(
  channelTransitions(clip.tracks.a, 'position')[1].type,
  'custom',
  'custom settings use the existing independent line clipboard'
);

const shifted = make(),
  shiftedClip = shifted.animations[0];
setTransition(shiftedClip.tracks.a, 'position', 0, 24, { type: 'easeinoutback', args: [2] });
insertAnimationKey(shiftedClip, 'a', 'position', 12, [0, 0, 0]);
assert.deepEqual(sample(shiftedClip, 12), [0, 0, 0]);
assert.equal(shiftedClip.tracks.a.transitions.position[0].type, 'easeinback');
assert.equal(shiftedClip.tracks.a.transitions.position[1].type, 'easeoutback');
insertAnimationKey(shiftedClip, 'a', 'scale', 12, [1, 1, 1]);
assert.deepEqual(sampleGroup(shiftedClip, 'a', 12).scale, [1, 1, 1]);

// Preserve only the interval being cut. Uncut splines keep their type and
// naturally use the new neighbouring key as their next control point.
const spline = make(),
  splineClip = spline.animations[0],
  splineTrack = splineClip.tracks.a;
splineTrack.position = [0, 8, 16, 24].map((frame, index) => ({ frame, value: [(index % 2) * 10, index ** 2, -index] }));
splineTrack.transitions.position = [0, 8, 16].map((from) => ({ from, to: from + 8, type: 'catmullrom', args: [] }));
const splineExpected = times.map((frame) => sample(splineClip, frame));
insertAnimationKey(splineClip, 'a', 'position', 12, sample(splineClip, 12));
times.forEach((frame, index) => {
  if (frame >= 8 && frame <= 16) near(sample(splineClip, frame), splineExpected[index], `cut spline ${frame}`);
});
assert.equal(
  splineTrack.transitions.position[0].type,
  'catmullrom',
  'the segment one key before the cut remains a spline'
);
assert.equal(
  splineTrack.transitions.position.at(-1).type,
  'catmullrom',
  'the segment one key after the cut remains a spline'
);
assert.equal(splineTrack.transitions.position[0].splineControls, undefined);
assert.equal(splineTrack.transitions.position.at(-1).splineControls, undefined);
assert.ok(
  times.some(
    (frame, index) =>
      frame > 0 && frame < 8 && sample(splineClip, frame).some((value, axis) => value !== splineExpected[index][axis])
  ),
  'uncut splines use their live new neighbour'
);
for (const gecko of [false, true]) {
  const output = exportBedrockAnimations([splineClip], names, 'spline', { gecko });
  const restored = importBedrockAnimations(output, spline, names)[0],
    sampler = createAnimationPoseSampler();
  for (const frame of times)
    near(
      sampler.sample(spline, restored, 'a', frame).position,
      sample(splineClip, frame),
      `preserved spline export gecko=${gecko}, frame=${frame}`
    );
  assert.deepEqual(sampler.diagnostics(), []);
}
const savedSpline = new CubeBricksProject(JSON.parse(spline.serialize()));
assert.equal(savedSpline.animations[0].tracks.a.transitions.position[0].type, 'catmullrom');
times.forEach((frame) =>
  near(sample(savedSpline.animations[0], frame), sample(splineClip, frame), `saved spline ${frame}`)
);
const splineBb = importBlockbenchAnimations(exportBlockbenchAnimations([splineClip], spline.groups), spline.groups)[0];
times.forEach((frame) => near(sample(splineBb, frame), sample(splineClip, frame), `bbmodel spline ${frame}`));
const beforeNextCut = times.map((frame) => sample(splineClip, frame));
insertAnimationKey(splineClip, 'a', 'position', 4, sample(splineClip, 4));
times.forEach((frame, index) => {
  if (frame <= 8) near(sample(splineClip, frame), beforeNextCut[index], `cutting the neighbouring spline ${frame}`);
});

// Existing transform recording can subdivide the generated custom curves too.
const genericExpected = times.map((frame) => sample(splineClip, frame));
setAnimationKey(splineClip, 'a', 'position', 10, sample(splineClip, 10));
times.forEach((frame, index) =>
  near(sample(splineClip, frame), genericExpected[index], `ordinary key writer ${frame}`)
);
setTransition(splineTrack, 'position', 8, 10, { type: 'linear' });
assert.equal(channelTransitions(splineTrack, 'position').find((segment) => segment.from === 8).curve, undefined);

const mixed = make(),
  mixedClip = mixed.animations[0];
mixedClip.tracks.a.position = [0, 8, 16, 24].map((frame, i) => ({ frame, value: [(i % 2) * 10, i ** 2, -i] }));
mixedClip.tracks.a.transitions.position = [0, 8, 16].map((from) => ({
  from,
  to: from + 8,
  type: from === 8 ? 'linear' : 'catmullrom',
  args: []
}));
insertAnimationKey(mixedClip, 'a', 'position', 12, sample(mixedClip, 12));
assert.deepEqual(
  mixedClip.tracks.a.transitions.position.map((segment) => segment.type),
  ['catmullrom', 'linear', 'linear', 'catmullrom']
);
for (const [language, label] of [
  [AppLanguage.SIMPLIFIED_CHINESE, '自定义曲线'],
  [AppLanguage.TRADITIONAL_CHINESE, '自訂曲線'],
  [AppLanguage.ENGLISH, 'Custom curve']
])
  assert.equal(translateUiKey('ui.animation-easing-custom', language), label);

for (const type of ['easeinoutback', 'easeoutelastic', 'catmullrom']) {
  const dynamic = make(),
    dynamicClip = dynamic.animations[0];
  dynamic.molangVariables = [{ field: 'v.offset', value: 3 }];
  dynamicClip.tracks.a.position[0].value = ['v.offset + q.key_frame_lerp_time', 1, 0];
  dynamicClip.tracks.a.position[1].value = ['v.offset + 20 + math.sin(q.anim_time * 90)', 4, 2];
  setTransition(dynamicClip.tracks.a, 'position', 0, 24, { type, args: type === 'catmullrom' ? [] : ['v.offset'] });
  const sourceSampler = createAnimationPoseSampler();
  insertAnimationKey(dynamicClip, 'a', 'position', 10, sourceSampler.sample(dynamic, dynamicClip, 'a', 10).position);
  for (const gecko of [false, true]) {
    const exported = exportBedrockAnimations([dynamicClip], names, 'test', { gecko });
    const restored = importBedrockAnimations(exported, dynamic, names)[0],
      sampler = createAnimationPoseSampler(),
      reference = createAnimationPoseSampler();
    for (const frame of [0, 3, 10, 16, 23.5, 24])
      near(
        sampler.sample(dynamic, restored, 'a', frame).position,
        reference.sample(dynamic, dynamicClip, 'a', frame).position,
        `dynamic ${type}, gecko=${gecko}, frame=${frame}`
      );
    assert.deepEqual(sampler.diagnostics(), []);
  }
}

const repeated = make(),
  repeatedClip = repeated.animations[0];
repeated.molangVariables = [{ field: 'v.power', value: 2 }];
setTransition(repeatedClip.tracks.a, 'position', 0, 24, { type: 'easeinback', args: ['v.power'] });
for (const frame of [12, 6, 3, 1.5]) {
  const sampler = createAnimationPoseSampler(),
    expected = times.map((frame) => sampler.sample(repeated, repeatedClip, 'a', frame).position);
  insertAnimationKey(repeatedClip, 'a', 'position', frame, sampler.sample(repeated, repeatedClip, 'a', frame).position);
  const actual = createAnimationPoseSampler();
  times.forEach((frame, index) =>
    near(
      actual.sample(repeated, repeatedClip, 'a', frame).position,
      expected[index],
      `repeated expression split ${frame}`
    )
  );
}
for (const gecko of [false, true]) {
  const output = exportBedrockAnimations([repeatedClip], names, 'repeated', { gecko });
  const restored = importBedrockAnimations(output, repeated, names)[0],
    sampler = createAnimationPoseSampler(),
    reference = createAnimationPoseSampler();
  for (const frame of [0, 0.5, 2, 5, 10, 17, 24])
    near(
      sampler.sample(repeated, restored, 'a', frame).position,
      reference.sample(repeated, repeatedClip, 'a', frame).position,
      `repeated expression export, gecko=${gecko}, frame=${frame}`
    );
  assert.deepEqual(sampler.diagnostics(), []);
}

console.log(
  'Key insertion: analytic easing/spline slices, repeated splits, Shift defaults, persistence, native/Gecko export and line clipboard passed.'
);
