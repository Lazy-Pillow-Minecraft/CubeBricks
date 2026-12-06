import assert from 'node:assert/strict';
import { CubeBricksProject, Group } from '../../../src/model.js';
import {
  createFunctionCurve,
  sampleFunctionProgress,
  replaceCurveX,
  setFunctionSharing,
  setFunctionSource,
  functionCurveSource,
  stationaryCurveAxes,
  functionPeakOffset
} from '../../../src/animation/curves/function-curve.js';
import { curveFunctionSources } from '../../../src/animation/curves/curve-function-sources.js';
import { createAnimationPoseSampler } from '../../../src/animation/preview/pose-sampler.js';
import { insertAnimationKey } from '../../../src/animation/keys/insert-key.js';
import { setTransition } from '../../../src/animation/keys/transitions.js';
import { exportBedrockAnimations, importBedrockAnimations } from '../../../src/animation/io/bedrock.js';
import { exportBlockbenchAnimations, importBlockbenchAnimations } from '../../../src/animation/io/blockbench.js';
import { transitionCurveData } from '../../../src/animation/ui/easing-curve.js';
import { MolangRuntime } from '../../../src/common/molang/runtime.js';
import { EASING_TYPES } from '../../../src/animation/curves/easing.js';
import { customCurveFormula } from '../../../src/animation/curves/custom-curve-export.js';
import { Molang } from '../../../src/vendor/molang/molang.js';

const near = (a, b, detail) =>
  a.forEach((value, axis) =>
    assert.ok(Math.abs(value - b[axis]) < 3e-6, `${detail}: axis=${axis}, ${value} != ${b[axis]}`)
  );
const names = new Map([['a', 'a']]);
const make = (curve) =>
  new CubeBricksProject({
    formatId: 'bedrock_entity',
    groups: [new Group({ uid: 'a', name: 'a' })],
    outliner: ['a'],
    molangVariables: [{ field: 'v.strength', value: 4 }],
    animations: [
      {
        uid: 'c',
        name: 'c',
        fps: 24,
        length: 24,
        tracks: {
          a: {
            position: [
              { frame: 0, value: [10, -20, 3] },
              { frame: 24, value: [30, 20, -7] }
            ],
            transitions: { position: [{ from: 0, to: 24, type: 'custom', args: [], curve }] }
          }
        }
      }
    ]
  });
const runtime = new MolangRuntime();
const read = (source, axis, x) => {
  runtime.setQueries({ key_frame_lerp_time: x });
  return runtime.evaluate(source, { fallback: NaN });
};
const defaultCurve = createFunctionCurve();
assert.deepEqual(defaultCurve.expressions, ['x', 'x', 'x']);
for (const x of [0, 0.1, 0.5, 1]) near(sampleFunctionProgress(defaultCurve, x, read).values, [x, x, x], 'default y=x');
const squared = { ...defaultCurve, sharedExpression: '4 + 2 * math.pow(x, 2)' };
for (const x of [0, 0.25, 0.5, 0.75, 1])
  near(sampleFunctionProgress(squared, x, read).values, [x * x, x * x, x * x], 'both endpoint normalization');
assert.deepEqual(sampleFunctionProgress({ ...defaultCurve, sharedExpression: '3' }, 0.5, read), {
  values: [0, 0, 0],
  issues: []
});
for (const source of ['4 + 12*x*(1-x)', 'math.sin(x*180)', 'math.pow(math.sin(x*360),2)']) {
  const loop = { ...defaultCurve, sharedExpression: source };
  near(
    sampleFunctionProgress(loop, source.includes('360') ? 0.25 : 0.5, read).values,
    [1, 1, 1],
    'closed curve peak maps to one'
  );
  near(
    sampleFunctionProgress(loop, 1 - 1e-8, read).values,
    [0, 0, 0],
    'closed curve returns to zero before the final jump'
  );
  near(sampleFunctionProgress(loop, 1, read).values, [1, 1, 1], 'closed curve jumps to one at the end');
  near(
    sampleFunctionProgress(loop, 1, read, { equalEndpoints: [true, false, true] }).values,
    [0, 1, 0],
    'returning axes suppress the closed function endpoint jump independently'
  );
}
near(
  sampleFunctionProgress(defaultCurve, 1, read, { equalEndpoints: [true, true, true] }).values,
  [1, 1, 1],
  'open functions retain their endpoint rule'
);
for (const source of ['math.sqrt(math.sin(180*x))', 'math.pow(math.sin(180*x),.25)', 'math.sqrt(math.cos(180*x-90))']) {
  const loop = { ...defaultCurve, sharedExpression: source };
  near(
    sampleFunctionProgress(loop, 0.5, read).values,
    [1, 1, 1],
    'roots of trig functions use peak normalization instead of a rounding residue'
  );
  near(
    sampleFunctionProgress(loop, 1, read, { equalEndpoints: [true, true, true] }).values,
    [0, 0, 0],
    'root curve endpoints close exactly'
  );
  const native = new Molang(
    { 'query.key_frame_lerp_time': 0.5 },
    { useOptimizer: false, useCache: false, assumeFlatEnvironment: true }
  );
  const formula = customCurveFormula(loop, 'query.key_frame_lerp_time', [10, 10, 10], [10, 10, 10]);
  const offsetFormula = customCurveFormula(
    { ...loop, peakOffset: 20 },
    'query.key_frame_lerp_time',
    [10, 10, 10],
    [10, 10, 10]
  );
  near(
    formula.map((value) => native.execute(value)),
    [10, 10, 10],
    'raw native evaluator stays bounded'
  );
  near(
    offsetFormula.map((value) => native.execute(value)),
    [30, 30, 30],
    'raw native evaluator reaches the requested peak'
  );
}
near(
  sampleFunctionProgress({ ...defaultCurve, shared: false, expressions: ['x*(1-x)', 'x', 'x*(1-x)'] }, 1, read, {
    equalEndpoints: [true, true, false]
  }).values,
  [0, 1, 1],
  'only axes with both kinds of equal endpoints suppress the jump'
);
near(
  sampleFunctionProgress({ ...defaultCurve, sharedExpression: 'x * 0.00000000000000000001' }, 0.25, read).values,
  [0.25, 0.25, 0.25],
  'small nonzero spans remain valid'
);
runtime.setVariables({ strength: 4 });
near(
  sampleFunctionProgress({ ...defaultCurve, sharedExpression: 'v.strength*x*x*(1-x)' }, 2 / 3, read).values,
  [1, 1, 1],
  'off-grid dynamic peak is refined'
);
for (const source of ['math.abs(x-.5)', '3+math.abs(x-.5)', 'q.anim_time+v.strength*math.abs(x-.5)']) {
  const curve = { ...defaultCurve, sharedExpression: source };
  near(sampleFunctionProgress(curve, 0.5, read).values, [-1, -1, -1], 'a trough maps without reversing its direction');
  near(sampleFunctionProgress(curve, 0.25, read).values, [-0.5, -0.5, -0.5], 'V-shaped curve keeps its shape');
  near(
    sampleFunctionProgress(curve, 1, read, { equalEndpoints: [true, true, true] }).values,
    [0, 0, 0],
    'trough returns to the common endpoints'
  );
}
near(
  sampleFunctionProgress({ ...defaultCurve, sharedExpression: 'q.anim_time-v.strength*x*x*(1-x)' }, 2 / 3, read).values,
  [-1, -1, -1],
  'off-grid dynamic trough is refined'
);
assert.equal(
  replaceCurveX("temp.xx = 'x'; // x\nreturn X + v.x + context.x;"),
  "temp.xx = 'x'; // x\nreturn (query.key_frame_lerp_time) + v.x + context.x;"
);

let separate = {
  ...defaultCurve,
  shared: false,
  separateInitialized: true,
  expressions: ['x', 'x*x', 'math.sin(x*90)']
};
let common = setFunctionSharing(separate, curveFunctionSources(separate), true, 1);
common = setFunctionSource(common, curveFunctionSources(common), 0, 'math.pow(x,3)');
separate = setFunctionSharing(common, curveFunctionSources(common), false);
assert.deepEqual(
  separate.expressions,
  ['x', 'x*x', 'math.sin(x*90)'],
  'common edits do not replace the separate functions'
);
const saved = JSON.parse(JSON.stringify(separate));
common = setFunctionSharing(saved, curveFunctionSources(saved), true);
assert.equal(
  functionCurveSource(common, 0),
  'math.pow(x,3)',
  'the common expression also survives toggling and persistence'
);
let firstSeparate = setFunctionSharing(squared, curveFunctionSources(squared), false);
assert.deepEqual(
  firstSeparate.expressions,
  [squared.sharedExpression, squared.sharedExpression, squared.sharedExpression],
  'first split starts from the edited common function'
);
let offsetModes = { ...defaultCurve, peakOffset: 20 };
offsetModes = setFunctionSharing(offsetModes, curveFunctionSources(offsetModes), false);
assert.deepEqual(offsetModes.peakOffsets, [20, 20, 20], 'splitting inherits the common offset');
offsetModes.peakOffsets = [2, -3, 7];
offsetModes = setFunctionSharing(offsetModes, curveFunctionSources(offsetModes), true);
assert.equal(functionPeakOffset(offsetModes, 0), 20, 'common offset remains independent');
offsetModes.peakOffset = 30;
offsetModes = setFunctionSharing(JSON.parse(JSON.stringify(offsetModes)), curveFunctionSources(offsetModes), false);
assert.deepEqual(
  [0, 1, 2].map((axis) => functionPeakOffset(offsetModes, axis)),
  [2, -3, 7],
  'axis offsets survive common edits and persistence'
);

for (const curve of [
  defaultCurve,
  squared,
  separate,
  common,
  { ...squared, sharedExpression: 'math.pow(x,2)*v.strength + q.anim_time' },
  { ...squared, sharedExpression: '3 + 12*x*(1-x)' },
  { ...squared, sharedExpression: 'math.sin(x*180)' },
  { ...squared, sharedExpression: 'math.sin(x*360)' },
  { ...squared, sharedExpression: 'math.sqrt(math.sin(180*x))' },
  { ...squared, sharedExpression: 'q.anim_time + v.strength*math.sqrt(math.sin(180*x))' },
  { ...squared, sharedExpression: 'q.anim_time + v.strength*x*(1-x)' },
  { ...squared, sharedExpression: 'q.anim_time + v.strength*x*x*(1-x)' },
  { ...squared, sharedExpression: 'math.abs(x-.5)' },
  { ...squared, sharedExpression: 'q.anim_time + v.strength*math.abs(x-.5)' },
  { ...squared, sharedExpression: 'q.anim_time - v.strength*x*x*(1-x)' },
  { ...squared, sharedExpression: '3' },
  { ...squared, sharedExpression: 'temp.offset = 2; return temp.offset + math.pow(x, 3);' }
]) {
  const project = make(curve),
    clip = project.animations[0],
    sampler = createAnimationPoseSampler();
  const expected = new Map();
  for (const frame of [0, 1, 6, 12, 18, 23.5, 24])
    expected.set(frame, sampler.sample(project, clip, 'a', frame).position);
  near(expected.get(0), [10, -20, 3], 'actual start');
  near(expected.get(24), [30, 20, -7], 'actual end');
  assert.deepEqual(sampler.diagnostics(), []);
  if (curve === squared)
    near(expected.get(6), [11.25, -17.5, 2.375], 'easing is mapped to movement, not used as movement');
  const chart = transitionCurveData(clip, { uid: 'a', channel: 'position', from: 0, to: 24 }, project);
  assert.equal(chart.series[0].points[0][1], 10);
  assert.equal(chart.series[0].points.at(-1)[1], 30, 'the chart shows actual movement values');
  for (const gecko of [false, true]) {
    let exported;
    try {
      exported = exportBedrockAnimations([clip], names, 'functions', { gecko });
    } catch (error) {
      error.message += ` (${curve.sharedExpression}, gecko=${gecko})`;
      throw error;
    }
    const restored = importBedrockAnimations(exported, project, names)[0],
      actual = createAnimationPoseSampler();
    for (const [frame, value] of expected)
      near(
        actual.sample(project, restored, 'a', frame).position,
        value,
        `native export gecko=${gecko}, frame=${frame}, function=${curve.sharedExpression || curve.expressions}`
      );
    assert.deepEqual(actual.diagnostics(), []);
  }
  const projectCopy = new CubeBricksProject(JSON.parse(project.serialize())),
    cbSampler = createAnimationPoseSampler();
  const bb = importBlockbenchAnimations(exportBlockbenchAnimations([clip], project.groups), project.groups)[0],
    bbSampler = createAnimationPoseSampler();
  for (const [frame, value] of expected) {
    near(cbSampler.sample(projectCopy, projectCopy.animations[0], 'a', frame).position, value, 'cbmodel');
    near(bbSampler.sample(project, bb, 'a', frame).position, value, 'bbmodel');
  }
  const inserted = createAnimationPoseSampler().sample(project, clip, 'a', 9.5).position;
  insertAnimationKey(clip, 'a', 'position', 9.5, inserted);
  const after = createAnimationPoseSampler();
  for (const [frame, value] of expected)
    near(after.sample(project, clip, 'a', frame).position, value, `splitting an authored function at ${frame}`);
}

// Generated edit sources are easing functions with unit endpoints, independent
// of the actual channel values. Activating the unchanged formula keeps motion.
for (const type of ['easeinoutback', 'catmullrom', 'easeoutelastic']) {
  const project = make(defaultCurve),
    clip = project.animations[0];
  setTransition(clip.tracks.a, 'position', 0, 24, { type, args: type.endsWith('back') ? [2] : [] });
  insertAnimationKey(clip, 'a', 'position', 9.5, createAnimationPoseSampler().sample(project, clip, 'a', 9.5).position);
  for (const segment of clip.tracks.a.transitions.position.filter((segment) => segment.type === 'custom')) {
    assert.ok(segment.curve.expressions?.length, 'generated curves contain editable function sources');
    const before = createAnimationPoseSampler(),
      probes = [0.01, 0.3, 0.7, 0.99].map((u) => segment.from + (segment.to - segment.from) * u);
    const values = probes.map((frame) => before.sample(project, clip, 'a', frame).position);
    segment.curve = { ...segment.curve, generated: false };
    const after = createAnimationPoseSampler();
    probes.forEach((frame, i) =>
      near(after.sample(project, clip, 'a', frame).position, values[i], `${type} generated editable formula`)
    );
    assert.deepEqual(after.diagnostics(), []);
  }
}

// Editing a generated function must not introduce motion on a flat source axis.
{
  const project = make(defaultCurve),
    clip = project.animations[0];
  clip.tracks.a.position.forEach((key) => {
    key.value[2] = 3;
  });
  setTransition(clip.tracks.a, 'position', 0, 24, { type: 'easeinoutback', args: [2] });
  insertAnimationKey(clip, 'a', 'position', 9.5, createAnimationPoseSampler().sample(project, clip, 'a', 9.5).position);
  const segment = clip.tracks.a.transitions.position.find((segment) => segment.type === 'custom');
  segment.curve = setFunctionSource(segment.curve, curveFunctionSources(segment.curve), 0, 'x*x');
  const sampler = createAnimationPoseSampler();
  assert.equal(sampler.sample(project, clip, 'a', 16).position[2], 3);
  const imported = importBedrockAnimations(exportBedrockAnimations([clip], names), project, names)[0];
  assert.equal(createAnimationPoseSampler().sample(project, imported, 'a', 16).position[2], 3);
}

// Sharing depends on easing shape, not on geometry amplitudes, static axes,
// temporary variable names or floating-point noise in generated coefficients.
for (const type of EASING_TYPES.filter((type) => !['custom', 'catmullrom'].includes(type))) {
  const project = make(defaultCurve),
    clip = project.animations[0];
  clip.tracks.a.position.forEach((key) => {
    key.value[2] = 3;
  });
  setTransition(clip.tracks.a, 'position', 0, 24, { type, args: [] });
  insertAnimationKey(clip, 'a', 'position', 9.5, createAnimationPoseSampler().sample(project, clip, 'a', 9.5).position);
  for (const segment of clip.tracks.a.transitions.position.filter((segment) => segment.type === 'custom')) {
    const functions = curveFunctionSources(segment.curve);
    assert.equal(functions.shared, true, `${type}: generated built-in easing defaults to shared`);
    const probes = [0.1, 0.4, 0.8].map((u) => segment.from + (segment.to - segment.from) * u);
    const before = createAnimationPoseSampler(),
      expected = probes.map((frame) => before.sample(project, clip, 'a', frame).position);
    segment.curve = { ...segment.curve, ...functions, generated: false };
    const after = createAnimationPoseSampler();
    probes.forEach((frame, i) =>
      near(after.sample(project, clip, 'a', frame).position, expected[i], `${type}: shared formula preserves motion`)
    );
  }
}

{
  const project = make(defaultCurve),
    clip = project.animations[0];
  clip.tracks.a.position = [
    [0, [2, -8, 3]],
    [8, [10, 4, 3]],
    [16, [30, 20, 3]],
    [24, [11, 26, 3]]
  ].map(([frame, value]) => ({ frame, value }));
  clip.tracks.a.transitions.position = [0, 8, 16].map((from) => ({ from, to: from + 8, type: 'catmullrom', args: [] }));
  insertAnimationKey(clip, 'a', 'position', 11, createAnimationPoseSampler().sample(project, clip, 'a', 11).position);
  const spline = clip.tracks.a.transitions.position.find((segment) => segment.type === 'custom');
  assert.equal(curveFunctionSources(spline.curve).shared, false, 'different spline geometry stays independent');
  const legacy = structuredClone(spline.curve);
  legacy.source = { type: 'easeoutelastic', args: [], points: [{ value: [10, -20, 3] }, { value: [30, 20, 3] }] };
  legacy.domain = [0.4, 1];
  legacy.shared = false;
  legacy.expressions = ['old x', 'old y', 'old z'];
  assert.equal(curveFunctionSources(legacy).shared, true, 'old untouched generated defaults are updated');
  legacy.generated = false;
  assert.deepEqual(
    curveFunctionSources(legacy).expressions,
    ['old x', 'old y', 'old z'],
    'authored independent formulas are never replaced'
  );
  assert.equal(curveFunctionSources(legacy).shared, false);
}

for (const offset of [0, 2, -4, [2, -4, 6]]) {
  const split = Array.isArray(offset);
  const curve = {
    ...defaultCurve,
    sharedExpression: 'x*(1-x)',
    expressions: ['x*(1-x)', 'x*(1-x)', 'x*(1-x)'],
    shared: !split,
    peakOffset: split ? 20 : offset,
    ...(split ? { peakOffsets: offset } : {})
  };
  const project = make(curve),
    clip = project.animations[0];
  clip.tracks.a.position = [
    { frame: 0, value: [10, 10, 10] },
    { frame: 24, value: [10, 30, 10] }
  ];
  assert.deepEqual(stationaryCurveAxes(clip.tracks.a, 'position', 0, 24), [0, 2]);
  const sampler = createAnimationPoseSampler();
  const peak = [10 + functionPeakOffset(curve, 0), 30, 10 + functionPeakOffset(curve, 2)];
  near(sampler.sample(project, clip, 'a', 12).position, peak, 'peak offset is relative and only affects equal axes');
  near(sampler.sample(project, clip, 'a', 24).position, [10, 30, 10], 'actual endpoint values remain intact');
  near(
    sampler.sample(project, clip, 'a', 24 - 1e-7).position,
    [10, 10, 10],
    'equal endpoints approach the start naturally while the unequal axis still jumps'
  );
  for (const gecko of [false, true]) {
    const imported = importBedrockAnimations(
      exportBedrockAnimations([clip], names, 'offset', { gecko }),
      project,
      names
    )[0];
    const actual = createAnimationPoseSampler();
    for (const frame of [0, 3, 12, 23.999, 24])
      near(
        actual.sample(project, imported, 'a', frame).position,
        sampler.sample(project, clip, 'a', frame).position,
        `offset native export gecko=${gecko}, frame=${frame}, offset=${offset}`
      );
  }
  const saved = new CubeBricksProject(JSON.parse(project.serialize()));
  assert.deepEqual(
    split
      ? saved.animations[0].tracks.a.transitions.position[0].curve.peakOffsets
      : saved.animations[0].tracks.a.transitions.position[0].curve.peakOffset,
    offset
  );
  const bb = importBlockbenchAnimations(exportBlockbenchAnimations([clip], project.groups), project.groups)[0];
  near(createAnimationPoseSampler().sample(project, bb, 'a', 12).position, peak, 'offset bbmodel persistence');
  const probes = [0, 2, 6, 11, 12, 19, 23.99, 24],
    before = probes.map((frame) => sampler.sample(project, clip, 'a', frame).position);
  insertAnimationKey(clip, 'a', 'position', 9.5, sampler.sample(project, clip, 'a', 9.5).position);
  const after = createAnimationPoseSampler();
  probes.forEach((frame, i) =>
    near(after.sample(project, clip, 'a', frame).position, before[i], 'insertion preserves offset mapping')
  );
}
console.log(
  'Function curves: local x, endpoint normalization, actual movement mapping, shared/separate persistence, generated formulas, splitting and export parity passed.'
);
