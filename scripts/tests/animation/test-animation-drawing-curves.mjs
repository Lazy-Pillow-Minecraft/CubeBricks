import assert from 'node:assert/strict';
import { CubeBricksProject, Group, exportBlockbench, importBlockbench } from '../../../src/model.js';
import { fitFourier, sampleFourier, fourierExpression } from '../../../src/animation/curves/fourier-fit.js';
import {
  setDrawingMode,
  setDrawingDefinition,
  setDrawingShared,
  setDrawingSettings,
  drawingDefinition,
  drawingFit,
  sampleDrawing,
  resetDrawing
} from '../../../src/animation/curves/drawing-curve.js';
import { snapBezierHandle } from '../../../src/animation/curves/bezier-handle-snap.js';
import { drawingCurveSource } from '../../../src/animation/curves/drawing-curve-source.js';
import { createFunctionCurve } from '../../../src/animation/curves/function-curve.js';
import { createAnimationPoseSampler } from '../../../src/animation/preview/pose-sampler.js';
import { exportBedrockAnimations, importBedrockAnimations } from '../../../src/animation/io/bedrock.js';
import { insertAnimationKey } from '../../../src/animation/keys/insert-key.js';
import { transitionCurveData } from '../../../src/animation/ui/easing-curve.js';
import { MolangRuntime } from '../../../src/common/molang/runtime.js';

const near = (a, b, message) =>
  a.forEach((value, i) => assert.ok(Math.abs(value - b[i]) < 3e-6, `${message}: ${value} != ${b[i]}`));
const sine = fitFourier((x) => 7 * Math.sin(Math.PI * x), { order: 32, tolerance: 1e-10 });
assert.equal(sine.order, 1);
assert.ok(sine.converged && sine.error < 1e-10);
assert.equal(sampleFourier(sine.coefficients, 0), 0);
assert.equal(sampleFourier(sine.coefficients, 1), 0);
const runtime = new MolangRuntime();
for (const [point, direction] of [
  [
    [9, 0.5],
    [1, 0]
  ],
  [
    [9, 5],
    [10, 6]
  ],
  [
    [9, -5],
    [10, -6]
  ]
]) {
  const snapped = snapBezierHandle([0, 0], [10, 6], point);
  assert.ok(
    Math.abs(snapped[0] * direction[1] - snapped[1] * direction[0]) < 1e-10,
    'Ctrl snaps to horizontal, endpoint chord or reflected chord'
  );
  assert.ok(
    Math.abs(Math.hypot(...snapped) - Math.hypot(...point)) < 1e-10,
    'snapping keeps the displayed handle length'
  );
}
for (const x of [0, 0.01, 0.4, 0.5, 0.9, 1]) {
  runtime.setQueries({ key_frame_lerp_time: x });
  near(
    [runtime.evaluate(fourierExpression(sine.coefficients, 'q.key_frame_lerp_time'))],
    [7 * Math.sin(Math.PI * x)],
    'degree-based Molang Fourier series'
  );
}
const strict = fitFourier((x) => Math.sin(Math.PI * x * 7), { order: 2, tolerance: 1e-5 });
assert.equal(strict.converged, false, 'an insufficient order never claims to meet tolerance');
assert.ok(strict.error > 0.9);

const names = new Map([['a', 'a']]);
const make = (curve) =>
  new CubeBricksProject({
    formatId: 'bedrock_entity',
    groups: [new Group({ uid: 'a', name: 'a' })],
    outliner: ['a'],
    animations: [
      {
        uid: 'draw',
        name: 'draw',
        fps: 24,
        length: 24,
        tracks: {
          a: {
            position: [
              { frame: 0, value: [10, -3, 10] },
              { frame: 24, value: [20, 12, 10] }
            ],
            transitions: { position: [{ from: 0, to: 24, type: 'custom', args: [], curve }] }
          }
        }
      }
    ]
  });
let bezier = setDrawingMode({ ...createFunctionCurve(), sharedExpression: 'x*x' }, 'bezier');
bezier = setDrawingDefinition(bezier, 0, {
  handles: [
    [0.15, 8],
    [0.7, -5]
  ]
});
assert.equal(sampleDrawing(drawingDefinition(bezier), 'bezier', 0), 0);
assert.equal(sampleDrawing(drawingDefinition(bezier), 'bezier', 1), 0);
const fit = drawingFit(bezier);
assert.ok(fit.error < 0.03);
assert.equal(
  fit.converged,
  fit.error <= 0.01,
  'steep curves report an unmet tolerance instead of hiding truncation error'
);
assert.equal(drawingFit(bezier), fit, 'geometry/settings fit is cached outside project data');
let curve = setDrawingMode(bezier, 'curve');
curve = setDrawingDefinition(curve, 0, {
  points: [
    [0, 0],
    [0.2, 6],
    [0.65, -4],
    [1, 0]
  ]
});
for (const [x, y] of drawingDefinition(curve).points)
  near([sampleDrawing(drawingDefinition(curve), 'curve', x)], [y], 'K-curve interpolates authored points');
curve = setDrawingShared(curve, false);
curve = setDrawingDefinition(curve, 1, {
  points: [
    [0, 0],
    [0.5, -7],
    [1, 0]
  ]
});
curve = setDrawingDefinition(curve, 2, {
  points: [
    [0, 0],
    [0.5, 12],
    [1, 0]
  ]
});
const savedY = structuredClone(drawingDefinition(curve, 1));
curve = setDrawingShared(curve, true);
curve = setDrawingDefinition(curve, 0, {
  points: [
    [0, 0],
    [0.5, 3],
    [1, 0]
  ]
});
curve = setDrawingShared(curve, false);
assert.deepEqual(drawingDefinition(curve, 1), savedY, 'sharing does not overwrite independent curves');
assert.deepEqual(
  drawingDefinition(setDrawingMode(curve, 'bezier')),
  drawingDefinition(bezier),
  'each editing mode retains its geometry'
);
assert.equal(
  setDrawingMode(curve, 'function').sharedExpression,
  'x*x',
  'switching to drawing never destroys the original function'
);

for (const authored of [
  bezier,
  curve,
  setDrawingSettings(curve, { order: 64, tolerance: 0.0001, samples: 1024 }),
  setDrawingSettings(curve, { smoothing: 0.001 })
]) {
  const project = make(authored),
    clip = project.animations[0],
    sampler = createAnimationPoseSampler(),
    expected = new Map();
  for (const frame of [0, 0.5, 2.25, 6, 12, 16.75, 23.5, 24])
    expected.set(frame, [...sampler.sample(project, clip, 'a', frame).position]);
  assert.ok(
    sampler.runtime.stats.evaluations > 0,
    'drawing modes execute Molang without enabling project-wide exported preview'
  );
  near(expected.get(0), [10, -3, 10], 'exact start');
  near(expected.get(24), [20, 12, 10], 'exact end');
  assert.ok(!project.formatData.animationMolangPreview, 'other transition previews remain unaffected');
  for (const gecko of [false, true]) {
    const document = exportBedrockAnimations([clip], names, 'draw', { gecko });
    const [imported] = importBedrockAnimations(document, project, names);
    for (const [frame, value] of expected)
      near(sampler.sample(project, imported, 'a', frame).position, value, `native/Gecko export parity ${gecko}`);
    assert.equal(sampler.diagnostics().length, 0, 'exported series stays within expression/step budgets');
  }
  const restored = new CubeBricksProject(JSON.parse(project.serialize()));
  const bb = importBlockbench(exportBlockbench(project));
  for (const copy of [restored, bb]) {
    assert.deepEqual(
      copy.animations[0].tracks.a.transitions.position[0].curve,
      authored,
      'authoring geometry, inactive modes and fit parameters persist'
    );
    near(sampler.sample(copy, copy.animations[0], 'a', 12).position, expected.get(12), 'project/BBmodel roundtrip');
  }
  const plot = transitionCurveData(clip, { uid: 'a', channel: 'position', from: 0, to: 24 }, project);
  const shared = authored.drawings[authored.editorMode].shared !== false;
  const source = drawingCurveSource(authored, clip.tracks.a, { channel: 'position', from: 0, to: 24 }, 0);
  runtime.setQueries({ key_frame_lerp_time: 0.5 });
  const sourceValue = runtime.evaluate(source, { fallback: NaN });
  near(
    [shared ? 10 + 10 * sourceValue : sourceValue],
    [expected.get(12)[0]],
    'displayed read-only Molang matches the actual shared/independent evaluator'
  );
  assert.equal(plot.series.length, shared ? 1 : 3);
  assert.equal(plot.fitted.length, shared ? 1 : 3);
  assert.deepEqual(shared ? plot.actualEndpoints : plot.endpoints, [
    [10, -3, 10],
    [20, 12, 10]
  ]);
  assert.deepEqual(plot.timeRange, shared ? [0, 1] : [0, 24]);
  if (shared) {
    assert.equal(plot.series[0].axis, null, 'one shared theme-colored normalized curve');
    assert.equal(drawingFit(authored, 0), drawingFit(authored, 1), 'all axes use the exact same fit');
    for (const [frame, value] of expected) {
      const progress = (value[0] - 10) / 10;
      near(
        [value[1], value[2]],
        [-3 + 15 * progress, 10],
        'shared easing uses each axis endpoint multiplier, including a zero-span axis'
      );
    }
    const split = make(setDrawingShared(authored, false, plot.actualEndpoints));
    for (const [frame, value] of expected)
      near(
        sampler.sample(split, split.animations[0], 'a', frame).position,
        value,
        'first split converts normalized geometry into actual axis units'
      );
  }
  const reset = resetDrawing(authored, 0);
  assert.deepEqual(drawingFit(reset).coefficients, [], 'reset restores a linear curve');
  assert.deepEqual(
    reset.drawings[reset.editorMode].settings,
    authored.drawings[authored.editorMode].settings,
    'reset retains fit settings'
  );
  const inserted = structuredClone(clip),
    at = 9;
  assert.ok(insertAnimationKey(inserted, 'a', 'position', at, [...sampler.sample(project, clip, 'a', at).position]));
  for (const [frame, value] of expected)
    near(sampler.sample(project, inserted, 'a', frame).position, value, 'inserting a key retains the fitted motion');
}
const stationary = make(curve),
  clip = stationary.animations[0],
  sampler = createAnimationPoseSampler();
assert.ok(
  Math.abs(sampler.sample(stationary, clip, 'a', 12).position[2] - 22) < 0.01,
  'equal endpoints use the authored 12-unit excursion, without 0-1 amplitude mapping'
);
const dynamic = make(
    setDrawingShared(bezier, false, [
      [10, -3, 10],
      [20, 12, 10]
    ])
  ),
  dynamicClip = dynamic.animations[0];
dynamicClip.tracks.a.position[0].value[0] = 'q.anim_time*3';
dynamicClip.tracks.a.position[1].value[0] = 'q.anim_time*7';
const dynamicPlot = transitionCurveData(dynamicClip, { uid: 'a', channel: 'position', from: 0, to: 24 }, dynamic);
for (const index of [64, 256, 480])
  near(
    [dynamicPlot.fitted[0].points[index][1]],
    [sampler.sample(dynamic, dynamicClip, 'a', (24 * index) / 512).position[0]],
    'dynamic endpoint programs retain their time-varying baseline in the plot'
  );
console.log(
  'Drawing curves: Fourier fitting/error limits, actual units, local Molang, XYZ/mode caches, key insertion and native/Gecko/BBmodel persistence passed.'
);
