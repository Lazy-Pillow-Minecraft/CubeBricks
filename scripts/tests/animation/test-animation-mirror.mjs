import assert from 'node:assert/strict';
import { CubeBricksProject, Group } from '../../../src/model.js';
import { canMirrorAnimationKeys, planMirrorAnimationKeys } from '../../../src/animation/keys/mirror.js';
import { pasteAnimationKeys } from '../../../src/animation/keys/clipboard.js';
import { createAnimationPoseSampler } from '../../../src/animation/preview/pose-sampler.js';
import { createFunctionCurve } from '../../../src/animation/curves/function-curve.js';
import { setDrawingMode, setDrawingDefinition, setDrawingShared } from '../../../src/animation/curves/drawing-curve.js';
import { insertAnimationKey } from '../../../src/animation/keys/insert-key.js';
import { animationCurveOptions } from '../../../src/common/core/animation-format.js';

const near = (a, b, context) => assert.ok(Math.abs(a - b) < 1e-6, `${context}: ${a} != ${b}`);
const group = (uid, name = uid, children = []) => new Group({ uid, name, children });
function projectWith(track, formatId = 'bedrock_entity') {
  return new CubeBricksProject({
    formatId,
    groups: [group('left', 'LeftArm'), group('right', 'rightArm')],
    outliner: ['left', 'right'],
    animations: [{ uid: 'clip', name: 'test', fps: 24, length: 24, tracks: { left: track } }]
  });
}
const key = (frame, value) => ({ frame, value });
const cells = (clip, uid = 'left', channel = null) =>
  ['position', 'rotation', 'scale']
    .filter((name) => !channel || name === channel)
    .flatMap((channel) =>
      (clip.tracks[uid]?.[channel] || []).map((key) => ({ clipUid: clip.uid, uid, channel, frame: key.frame }))
    );

const curves = [
  createFunctionCurve(),
  { ...createFunctionCurve(), sharedExpression: 'math.sin(180*x)', peakOffset: 2 },
  {
    ...createFunctionCurve(),
    shared: false,
    expressions: ['math.sin(180*x)', 'math.sin(360*x)', 'math.abs(x-.5)'],
    peakOffset: 3
  }
];
for (const mode of ['bezier', 'curve']) {
  const curve = setDrawingDefinition(
    setDrawingMode(createFunctionCurve(), mode),
    0,
    mode === 'bezier'
      ? {
          handles: [
            [0.13, 0.7],
            [0.75, -0.4]
          ]
        }
      : {
          points: [
            [0, 0],
            [0.2, -0.5],
            [0.7, 0.9],
            [1, 0]
          ]
        }
  );
  curves.push(
    curve,
    setDrawingShared(curve, false, [
      [3, 5, 7],
      [8, 5, 3]
    ])
  );
}
let probes = 0;
for (const format of ['bedrock_entity', 'modded_entity'])
  for (const channel of ['position', 'rotation', 'scale'])
    for (const shape of ['linear', 'easeinoutbounce', ...curves]) {
      const a = [3, 5, 7],
        b = typeof shape === 'object' && shape.peakOffset ? a : [8, 5, 3];
      const segment = {
        from: 0,
        to: 24,
        type: typeof shape === 'string' ? shape : 'custom',
        ...(typeof shape === 'object' ? { curve: shape } : {})
      };
      const project = projectWith(
        { [channel]: [key(0, a), key(24, b)], transitions: { [channel]: [segment] } },
        format
      );
      const clip = project.animations[0],
        selection = cells(clip, 'left', channel),
        source = JSON.stringify(clip.tracks.left);
      assert.ok(canMirrorAnimationKeys(project, clip, selection));
      const plan = planMirrorAnimationKeys(project, clip, selection);
      pasteAnimationKeys(clip, plan);
      assert.equal(JSON.stringify(clip.tracks.left), source, 'mirror copy leaves the source intact');
      const sampler = createAnimationPoseSampler(),
        signs = channel === 'position' ? [-1, 1, 1] : channel === 'rotation' ? [1, -1, -1] : [1, 1, 1];
      for (const u of [0, 0.07, 0.3, 0.5, 0.8, 0.99, 1]) {
        const left = sampler.sample(project, clip, 'left', u * 24)[channel],
          right = sampler.sample(project, clip, 'right', u * 24)[channel];
        right.forEach((value, axis) => {
          near(value, left[axis] * signs[axis], `${format}/${channel}/${segment.type}/${u}/${axis}`);
          probes++;
        });
      }
      // Slicing retains an analytic source; its physical points and nested curve
      // residuals must be reflected as well as the visible endpoint values.
      const sliceProject = projectWith(structuredClone(clip.tracks.left), format),
        sliced = sliceProject.animations[0];
      const value = createAnimationPoseSampler().sample(sliceProject, sliced, 'left', 9)[channel];
      insertAnimationKey(sliced, 'left', channel, 9, value, animationCurveOptions(sliceProject));
      pasteAnimationKeys(sliced, planMirrorAnimationKeys(sliceProject, sliced, cells(sliced, 'left', channel)));
      const slicedSampler = createAnimationPoseSampler();
      for (const u of [0.1, 0.3, 0.6, 0.9]) {
        const left = slicedSampler.sample(sliceProject, sliced, 'left', u * 24)[channel],
          right = slicedSampler.sample(sliceProject, sliced, 'right', u * 24)[channel];
        right.forEach((value, axis) => {
          near(value, left[axis] * signs[axis], `sliced ${format}/${channel}/${segment.type}/${u}/${axis}`);
          probes++;
        });
      }
    }

const dynamic = projectWith({
  rotation: [
    { frame: 0, value: ['t.a=q.anim_time*10;return t.a+2;', 0, 0], uniform: true, uniformFactors: [1, -1, 1] },
    { frame: 24, value: [9, 8, 7], pre: ['q.anim_time*3', 4, 5] }
  ]
});
const dynamicClip = dynamic.animations[0];
pasteAnimationKeys(dynamicClip, planMirrorAnimationKeys(dynamic, dynamicClip, cells(dynamicClip)));
const dynamicSampler = createAnimationPoseSampler();
for (const frame of [0, 5, 12, 24]) {
  const a = dynamicSampler.sample(dynamic, dynamicClip, 'left', frame).rotation,
    b = dynamicSampler.sample(dynamic, dynamicClip, 'right', frame).rotation;
  b.forEach((value, axis) => near(value, a[axis] * [1, -1, -1][axis], 'Molang programs, pre/post and uniform factors'));
}

const exchange = projectWith({ position: [key(0, [1, 2, 3]), key(12, [4, 5, 6])] });
const exchangeClip = exchange.animations[0];
exchangeClip.tracks.right = { position: [key(0, [9, 8, 7]), key(7, [3, 2, 1])] };
const planned = planMirrorAnimationKeys(exchange, exchangeClip, [
  ...cells(exchangeClip),
  ...cells(exchangeClip, 'right')
]);
pasteAnimationKeys(exchangeClip, planned);
assert.deepEqual(exchangeClip.tracks.left.position.find((key) => key.frame === 0).value, [-9, 8, 7]);
assert.deepEqual(exchangeClip.tracks.right.position.find((key) => key.frame === 0).value, [-1, 2, 3]);
assert.ok(
  exchangeClip.tracks.right.position.some((key) => key.frame === 7),
  'unselected destination frames survive'
);
assert.equal(exchangeClip.length, 24, 'time is retained instead of moving copied keys to the cursor');

const hierarchy = new CubeBricksProject({
  groups: [
    group('a', 'RigA', ['al', 'ar']),
    group('b', 'RigB', ['bl', 'br']),
    group('al', 'arm_left'),
    group('ar', 'ARM_RIGHT'),
    group('bl', 'arm_left'),
    group('br', 'arm_right'),
    group('bright', 'Bright')
  ],
  outliner: ['a', 'b', 'bright'],
  animations: [
    {
      uid: 'clip',
      fps: 24,
      length: 24,
      tracks: { al: { position: [key(0, [1, 0, 0])] }, bright: { position: [key(0, [1, 0, 0])] } }
    }
  ]
});
const hierarchyClip = hierarchy.animations[0];
assert.equal(
  planMirrorAnimationKeys(hierarchy, hierarchyClip, cells(hierarchyClip, 'al')).keys[0].uid,
  'ar',
  'duplicate names prefer the corresponding hierarchy'
);
assert.equal(
  canMirrorAnimationKeys(hierarchy, hierarchyClip, cells(hierarchyClip, 'bright')),
  false,
  'ordinary word fragments are not directions'
);
assert.equal(planMirrorAnimationKeys(hierarchy, null, []).keys.length, 0);
console.log(
  `Animation mirror: ${probes} curve/axis samples, both formats, analytic slices, Molang, uniform/pre/post, group matching and simultaneous exchange passed.`
);
