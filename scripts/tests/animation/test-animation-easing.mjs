import assert from 'node:assert/strict';
import { CubeBricksProject, Group, exportBlockbench, importBlockbench } from '../../../src/model.js';
import { EASING_TYPES, easingArgument, easingProgress, easingFormula } from '../../../src/animation/curves/easing.js';
import { setTransition, channelTransitions } from '../../../src/animation/keys/transitions.js';
import { importBedrockAnimations, exportBedrockAnimations } from '../../../src/animation/io/bedrock.js';
import { sampleChannel, setAnimationKey, moveAnimationKey } from '../../../src/animation/model.js';
import { setAnimationFps } from '../../../src/animation/preview/playback.js';
import { MolangRuntime } from '../../../src/common/molang/runtime.js';
import { createAnimationPoseSampler } from '../../../src/animation/preview/pose-sampler.js';
import { reconcileAnimationState } from '../../../src/animation/editing/restore-state.js';
import { transitionCurveData, transitionCurveMarkup } from '../../../src/animation/ui/easing-curve.js';
import { molangTokens } from '../../../src/common/molang/syntax.js';

const names = new Map([['bone', 'bone']]);
{
  const project = new CubeBricksProject({
    formatId: 'bedrock_entity',
    groups: [new Group({ uid: 'bone', name: 'bone' })],
    outliner: ['bone'],
    animations: [
      {
        name: 'door',
        fps: 24,
        length: 91,
        tracks: {
          bone: {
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
  const output = Object.values(
    exportBedrockAnimations(project.animations, names, 'door', { gecko: true }).animations
  )[0];
  const positions = output.bones.bone.position;
  assert.equal(output.animation_length, 91 / 24, 'duration retains the exact final timestamp');
  assert.ok(positions[String(88 / 24)], '24-fps timestamps are not shortened to 14 decimal digits');
  for (const entry of Object.values(positions)) {
    assert.ok(
      entry.vector && !entry.pre && !entry.post,
      'Gecko uses a single time-dependent vector instead of shifted pre/post frames'
    );
    for (const value of entry.vector)
      if (typeof value === 'string')
        assert.ok(
          molangTokens(value)
            .filter((token) => token.kind === 'number')
            .every((token) => !token.text.startsWith('.') && !/e/i.test(token.text))
        );
  }
  assert.equal(positions['1.75'].easing, 'linear', 'Gecko 4.9.2 spline compatibility uses Molang');
  assert.equal(positions[String(88 / 24)].easing, 'linear', 'step edges use frame-domain Molang');
  assert.equal(positions[String(91 / 24)].easing, 'easeinbounce', 'compatible neighbouring easing stays native');
  assert.ok(
    positions['1.75'].vector.some((value) => typeof value === 'string'),
    'Molang fallback is retained'
  );
}
const make = (
  keys = [
    { frame: 0, value: [10, 2, 3] },
    { frame: 24, value: [30, 4, 6] }
  ]
) =>
  new CubeBricksProject({
    formatId: 'bedrock_entity',
    groups: [new Group({ uid: 'bone', name: 'bone' })],
    outliner: ['bone'],
    animations: [{ uid: 'curve', name: 'curve', fps: 24, length: 24, tracks: { bone: { scale: keys } } }]
  });
const near = (a, b, detail = '') => assert.ok(Math.abs(a - b) < 2e-6, `${detail}: ${a} != ${b}`);
const probes = [0, 1e-7, 0.01, 0.1, 0.25, 0.499999, 0.5, 0.500001, 0.75, 0.9, 0.9999999, 1];
const chartProject = make(),
  chartClip = chartProject.animations[0];
const chartSelection = { uid: 'bone', channel: 'scale', from: 0, to: 24 };
setTransition(chartClip.tracks.bone, 'scale', 0, 24, { type: 'easeinoutback', args: [2] });
const chartSnapshot = JSON.stringify(chartProject);
const chart = transitionCurveData(chartClip, chartSelection, chartProject);
assert.ok(chart.minimum < 0 && chart.maximum > 1, 'chart includes overshoot in its vertical range');
assert.ok(!/NaN|Infinity/.test(transitionCurveMarkup(chart)));
setTransition(chartClip.tracks.bone, 'scale', 0, 24, { type: 'step', args: [5] });
assert.ok(
  transitionCurveMarkup(transitionCurveData(chartClip, chartSelection, chartProject)).includes('H'),
  'steps use horizontal/vertical segments'
);
setTransition(chartClip.tracks.bone, 'scale', 0, 24, { type: 'easeinoutback', args: [2] });
assert.equal(JSON.stringify(chartProject), chartSnapshot, 'drawing does not mutate source keys or curves');
const runtime = new MolangRuntime();
for (const steps of [2, 3, 5, 6, 7, 10, 16])
  for (let i = 0; i < steps; i++) {
    const size = 1 / steps;
    for (const u of [i / steps, i * size, i / steps + 1e-10, Math.max(0, i / steps - 1e-10)]) {
      let low = 0,
        high = steps - 1;
      while (high - low > 1) {
        const middle = Math.floor((low + high) / 2);
        if (u >= middle * size) low = middle;
        else high = middle;
      }
      const expected = u > (steps - 1) * size ? (steps - 1) * size : low * size;
      near(easingProgress('step', u, steps), expected, `step boundary ${steps}:${u}`);
      runtime.setQueries({ u });
      near(runtime.evaluate(easingFormula('step', 'q.u', steps)), expected, `Molang step boundary ${steps}:${u}`);
    }
  }
for (const type of EASING_TYPES.filter((type) => !['catmullrom'].includes(type))) {
  const argument = easingArgument(type)?.value;
  for (const u of probes) {
    if (u === 1) continue;
    runtime.setQueries({ u });
    const source = easingFormula(type, 'q.u', argument);
    near(runtime.evaluate(source), easingProgress(type, u, argument), `${type} formula at ${u}`);
    assert.equal(runtime.issues.size, 0, `${type}: ${JSON.stringify([...runtime.issues])}`);
  }
  const project = make(),
    clip = project.animations[0];
  setTransition(clip.tracks.bone, 'scale', 0, 24, { type, args: argument === undefined ? [] : [argument] });
  for (const gecko of [false, true]) {
    const output = exportBedrockAnimations([clip], names, 'test', { gecko });
    const restored = importBedrockAnimations(output, project, names)[0];
    const sampler = createAnimationPoseSampler();
    for (const u of probes)
      near(
        sampler.sample(project, restored, 'bone', u * 24).scale[0],
        sampleChannel(clip.tracks.bone.scale, u * 24, 'scale')[0],
        `${type}, gecko=${gecko}, u=${u}`
      );
  }
}

// One middle key has independent incoming/outgoing curves and a discontinuity.
const project = make([
  { frame: 0, value: ['q.anim_time+10', 2, 3] },
  { frame: 24, pre: ['q.anim_time+20', 3, 4], value: ['q.anim_time+40', 5, 6] },
  { frame: 48, value: ['q.anim_time+70', 7, 8] }
]);
const clip = project.animations[0],
  track = clip.tracks.bone;
setTransition(track, 'scale', 0, 24, { type: 'easeinoutback', args: [1.7] });
setTransition(track, 'scale', 24, 48, { type: 'easeoutelastic', args: [2] });
for (const gecko of [false, true]) {
  const output = exportBedrockAnimations([clip], names, 'test', { gecko });
  const restored = importBedrockAnimations(output, project, names)[0];
  const before = createAnimationPoseSampler(),
    after = createAnimationPoseSampler();
  for (const u of [...probes, ...probes.map((value) => value + 1)])
    near(
      after.sample(project, restored, 'bone', u * 24).scale[0],
      before.sample(project, clip, 'bone', u * 24).scale[0],
      `independent sides, gecko=${gecko}, t=${u}`
    );
}

// Restoring only transition data can reuse the exact same key array. Sampling
// must read the restored segment plan, not an old runtime attachment on it.
const undoProject = make(),
  undoClip = undoProject.animations[0],
  saved = structuredClone(undoProject.animations);
setTransition(undoClip.tracks.bone, 'scale', 0, 24, { type: 'easeinquad', args: [] });
undoProject.animations = reconcileAnimationState(saved, undoProject.animations);
assert.equal(
  undoProject.animations[0].tracks.bone.scale,
  undoClip.tracks.bone.scale,
  'undo retains unchanged node arrays'
);
near(
  createAnimationPoseSampler().sample(undoProject, undoProject.animations[0], 'bone', 12).scale[0],
  20,
  'undo restores linear preview'
);

// Gecko has no default key_frame_lerp_time query: compile the original interval
// ratio explicitly, including a node's different incoming/outgoing intervals.
const ratios = make([
  { frame: 0, value: ['q.key_frame_lerp_time+1', 1, 1] },
  { frame: 24, pre: ['query.key_frame_lerp_time+3', 1, 1], value: ['q.key_frame_lerp_time+5', 1, 1] },
  { frame: 72, value: ['q.key_frame_lerp_time+9', 1, 1] }
]);
const ratioClip = ratios.animations[0];
setTransition(ratioClip.tracks.bone, 'scale', 0, 24, { type: 'easeinoutquad', args: [] });
setTransition(ratioClip.tracks.bone, 'scale', 24, 72, { type: 'easeoutback', args: [] });
const ratioOutput = exportBedrockAnimations([ratioClip], names, 'test', { gecko: true });
assert.ok(!JSON.stringify(ratioOutput).includes('key_frame_lerp_time'));
const ratioRestored = importBedrockAnimations(ratioOutput, ratios, names)[0];
const ratioBefore = createAnimationPoseSampler(),
  ratioAfter = createAnimationPoseSampler();
for (const frame of [0, 6, 12, 23.99, 24, 36, 48, 71.99, 72, 80])
  near(
    ratioAfter.sample(ratios, ratioRestored, 'bone', frame).scale[0],
    ratioBefore.sample(ratios, ratioClip, 'bone', frame).scale[0],
    `Gecko ratio ${frame}`
  );

// A native Gecko destination easing is read from vector/easing/easingArgs.
const document = {
  animations: {
    run: {
      bones: {
        bone: {
          scale: {
            '0': { vector: [1, 1, 1] },
            '1': { vector: [5, 5, 5], easing: 'easeInOutQuad' },
            '2': { vector: [9, 9, 9], easing: 'step', easingArgs: [5] }
          }
        }
      }
    }
  }
};
const imported = importBedrockAnimations(document, project, names)[0];
near(sampleChannel(imported.tracks.bone.scale, 6, 'scale')[0], 1.5, 'destination InOut easing');
assert.equal(imported.tracks.bone.transitions.scale[0].type, 'easeinoutquad');
assert.equal(imported.tracks.bone.transitions.scale[1].args[0], 5);
const importedOutput = exportBedrockAnimations([imported], names, 'test', { gecko: true });
assert.equal(importedOutput.animations.run.bones.bone.scale['1'].easing, 'easeinoutquad');
assert.equal(
  importedOutput.animations.run.bones.bone.scale['2'].easing,
  'linear',
  'imported step uses the same compatibility path as authored step'
);
const importedRoundtrip = importBedrockAnimations(importedOutput, project, names)[0];
const importedSampler = createAnimationPoseSampler(),
  importedRoundtripSampler = createAnimationPoseSampler();
for (const frame of [0, 6, 24, 25, 30, 36, 47.99, 48])
  near(
    importedRoundtripSampler.sample(project, importedRoundtrip, 'bone', frame).scale[0],
    importedSampler.sample(project, imported, 'bone', frame).scale[0],
    `imported Gecko step ${frame}`
  );

// Imported spline flags may affect both sides unless an explicit pre breaks it.
const spline = make([
  { frame: 0, value: [1, 1, 1] },
  { frame: 24, value: [2, 2, 2], lerpMode: 'catmullrom' },
  { frame: 48, value: [8, 8, 8] },
  { frame: 72, value: [3, 3, 3] }
]);
const splineClip = spline.animations[0];
const splineChart = transitionCurveData(splineClip, { uid: 'bone', channel: 'scale', from: 24, to: 48 }, spline);
assert.equal(splineChart.series.length, 3, 'spline chart samples actual XYZ channels with neighbour keys');
near(
  splineChart.series[0].points[128][1],
  sampleChannel(splineClip.tracks.bone.scale, 36, 'scale')[0],
  'spline chart matches animation sampler'
);
assert.deepEqual(
  channelTransitions(splineClip.tracks.bone, 'scale').map((segment) => segment.type),
  ['catmullrom', 'catmullrom', 'linear']
);
const splineOutput = exportBedrockAnimations([splineClip], names, 'test');
const splineRestored = importBedrockAnimations(splineOutput, spline, names)[0];
const originalSampler = createAnimationPoseSampler(),
  restoredSampler = createAnimationPoseSampler();
for (let frame = 0; frame <= 72; frame += 0.75)
  near(
    restoredSampler.sample(spline, splineRestored, 'bone', frame).scale[0],
    originalSampler.sample(spline, splineClip, 'bone', frame).scale[0],
    `spline neighbourhood ${frame}`
  );
const scriptedSpline = make([
  { frame: 0, value: ['v.a=1; return v.a+q.anim_time;', 1, 1] },
  { frame: 24, value: ['q.anim_time<1.5?{return 2;};return 4;', 2, 2], lerpMode: 'catmullrom' },
  { frame: 48, value: [8, 8, 8] },
  { frame: 72, value: [3, 3, 3] }
]);
for (const gecko of [false, true]) {
  const original = scriptedSpline.animations[0];
  const restored = importBedrockAnimations(
    exportBedrockAnimations([original], names, 'test', { gecko }),
    scriptedSpline,
    names
  )[0];
  const before = createAnimationPoseSampler(),
    after = createAnimationPoseSampler();
  for (let frame = 0; frame <= 72; frame += 3)
    near(
      after.sample(scriptedSpline, restored, 'bone', frame).scale[0],
      before.sample(scriptedSpline, original, 'bone', frame).scale[0],
      `spline programs ${frame}`
    );
}

// Compound endpoint programs are weighted at their return value.
const programs = make([
  { frame: 0, value: ['v.a=2;return v.a+q.anim_time;', 1, 1] },
  { frame: 24, value: ['q.anim_time<.5?{return 10;};return 20;', 1, 1] }
]);
const programClip = programs.animations[0];
setTransition(programClip.tracks.bone, 'scale', 0, 24, { type: 'easeinoutcubic', args: [] });
for (const gecko of [false, true]) {
  const output = exportBedrockAnimations([programClip], names, 'test', { gecko });
  if (gecko)
    for (const entry of Object.values(output.animations['animation.test.curve'].bones.bone.scale))
      assert.ok(
        entry.vector.every((value) => typeof value !== 'string' || !/[{}]/.test(value)),
        'Gecko receives no compound blocks'
      );
  const restored = importBedrockAnimations(output, programs, names)[0];
  const before = createAnimationPoseSampler(),
    after = createAnimationPoseSampler();
  for (const u of probes)
    near(
      after.sample(programs, restored, 'bone', u * 24).scale[0],
      before.sample(programs, programClip, 'bone', u * 24).scale[0],
      `program ${u}`
    );
  assert.equal(after.diagnostics().length, 0);
}

// Track-owned segments survive persistence, BBmodel, retiming and node edits.
const roundtrip = importBlockbench(exportBlockbench(project)).animations[0];
assert.deepEqual(roundtrip.tracks.bone.transitions, clip.tracks.bone.transitions);
const nativeBb = exportBlockbench(make());
delete nativeBb.animations[0].animators.bone.cubebricks_transitions;
delete nativeBb.animations[0].animators.bone.cubebricks_transition_fps;
nativeBb.animations[0].animators.bone.keyframes = [
  { channel: 'scale', time: 0, interpolation: 'linear', data_points: [{ x: 10, y: 10, z: 10 }] },
  {
    channel: 'scale',
    time: 1,
    easing: 'easeInOutQuad',
    interpolation: 'linear',
    data_points: [{ x: 30, y: 30, z: 30 }]
  }
];
const nativeBbClip = importBlockbench(nativeBb).animations[0];
near(sampleChannel(nativeBbClip.tracks.bone.scale, 6, 'scale')[0], 12.5, 'model imports destination-key Gecko easing');
const exportedWithFlag = make();
exportedWithFlag.formatData.geckoLib = true;
assert.equal(importBlockbench(exportBlockbench(exportedWithFlag)).formatData.geckoLib, true);
assert.equal(new CubeBricksProject(JSON.parse(JSON.stringify(exportedWithFlag))).formatData.geckoLib, true);
setAnimationFps(clip, 48);
assert.equal(track.transitions.scale[0].to, 48);
setAnimationKey(clip, 'bone', 'scale', 24, [15, 3, 4]);
assert.equal(track.transitions.scale[0].type, 'easeinoutback');
assert.equal(track.transitions.scale[1].type, 'easeinoutback');
moveAnimationKey(clip, 'bone', 24, 30, false, 'scale');
assert.equal(track.transitions.scale[0].to, 30);
assert.equal(track.transitions.scale[1].from, 30);
console.log(
  'All Gecko easings, native/Molang export parity, independent sides, dynamic endpoints, spline neighbourhoods, import, persistence and retiming passed.'
);
