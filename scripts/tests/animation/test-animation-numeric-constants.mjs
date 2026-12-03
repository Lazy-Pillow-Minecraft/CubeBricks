import assert from 'node:assert/strict';
import { CubeBricksProject, Group, exportBlockbench, importBlockbench } from '../../../src/model.js';
import {
  extractAnimationConstants,
  inlineAnimationConstants
} from '../../../src/animation/molang/numeric-constants.js';
import { createAnimationPoseSampler } from '../../../src/animation/preview/pose-sampler.js';
import { exportBedrockAnimations, importBedrockAnimations } from '../../../src/animation/io/bedrock.js';
import { curveFunctionSources } from '../../../src/animation/curves/curve-function-sources.js';
import { EASING_TYPES, easingProgress } from '../../../src/animation/curves/easing.js';
import { easingFunctionSource } from '../../../src/animation/curves/easing-function-source.js';
import { MolangRuntime } from '../../../src/common/molang/runtime.js';
import { replaceCurveX } from '../../../src/animation/curves/function-curve.js';
import { createExportedMolangClip } from '../../../src/animation/molang/molang-preview.js';

const project = new CubeBricksProject({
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
            { frame: 0, value: ['123456*q.anim_time', 0, 0] },
            { frame: 24, value: ['123456*2', 0, 0] }
          ],
          rotation: [{ frame: 0, value: ['0.123456 + -0.123456 + 12345 + 12345', 0, 0] }]
        }
      }
    }
  ]
});
const clips = project.animations,
  before = JSON.stringify(clips);
const extracted = extractAnimationConstants(clips);
assert.equal(extracted.count, 2);
assert.deepEqual(
  extracted.variables.map((row) => row.value),
  [123456, 0.123456]
);
assert.deepEqual(
  extracted.variables.map((row) => row.name),
  ['num_1', 'num_2']
);
assert.deepEqual(
  extracted.variables.map((row) => row.field),
  ['v.num_1', 'v.num_2']
);
assert.ok(extracted.animations[0].tracks.a.position[0].value[0].includes('v.num_1'));
assert.equal(JSON.stringify(clips), before, 'planning never mutates live project or undo baseline');
assert.ok(
  extracted.animations[0].tracks.a.rotation[0].value[0].includes('12345 + 12345'),
  'strictly greater than five digits'
);
assert.equal(
  extractAnimationConstants(extracted.animations, extracted.variables),
  null,
  'second extraction is a no-op'
);
assert.equal(extractAnimationConstants(clips, [], 6).count, 1, 'threshold is adjustable');
const comments = [{ tracks: { a: { position: [{ value: ["'123456';/*123456*/return 123456; //123456", 0, 0] }] } } }];
assert.equal(extractAnimationConstants(comments), null, 'strings and comments do not create false duplicates');
const occupied = extractAnimationConstants(clips, [{ field: 'VARIABLE.NUM_1', value: 8 }]);
assert.equal(occupied.variables[1].field, 'v.num_2');
const labeled = extractAnimationConstants(clips, [{ field: 'v.other', name: 'num_1', value: 8 }]);
assert.equal(labeled.variables[1].name, 'num_2', 'generated names also avoid existing display names');
const limited = extractAnimationConstants(
  clips,
  Array.from({ length: 255 }, (_, i) => ({ field: `v.a${i}`, value: 0 }))
);
assert.equal(limited.variables.length, 256);
assert.equal(limited.count, 1, 'variable cap never creates undefined references');
project.animations = extracted.animations;
project.molangVariables = extracted.variables;
const restored = new CubeBricksProject(JSON.parse(project.serialize()));
assert.deepEqual(
  restored.molangVariables,
  extracted.variables,
  'constant flags and exact doubles survive project round-trip'
);
const sampler = createAnimationPoseSampler(),
  reference = new CubeBricksProject({ ...JSON.parse(project.serialize()), animations: clips, molangVariables: [] });
for (const frame of [0, 1, 6, 12, 23.5, 24]) {
  assert.deepEqual(
    sampler.sample(project, project.animations[0], 'a', frame).position,
    sampler.sample(reference, clips[0], 'a', frame).position,
    'extraction preserves actual movement'
  );
}
for (const gecko of [false, true]) {
  const result = exportBedrockAnimations(extracted.animations, new Map([['a', 'a']]), 'model', {
    gecko,
    variables: extracted.variables
  });
  assert.ok(!JSON.stringify(result).includes('v.num_'), 'native assets are self-contained');
  const [clip] = importBedrockAnimations(result, project, new Map([['a', 'a']]));
  const native = new CubeBricksProject({ groups: [new Group({ uid: 'a', name: 'a' })], animations: [clip] });
  assert.deepEqual(
    sampler.sample(native, native.animations[0], 'a', 12).position,
    sampler.sample(reference, clips[0], 'a', 12).position
  );
}
const bb = importBlockbench(exportBlockbench(restored));
assert.ok(
  !JSON.stringify(bb.animations).includes('v.num_'),
  'BBmodel expressions and transition metadata retain their values'
);
assert.equal(inlineAnimationConstants(clips), clips, 'ordinary external variables are never rewritten');
const reused = extractAnimationConstants(clips, [
  { uid: 'constant', field: 'v.saved_number', value: 123456, exportConstant: true }
]);
assert.equal(
  reused.variables.filter((row) => row.value === 123456).length,
  1,
  'reuse extracted constants with the same exact value'
);
assert.ok(reused.animations[0].tracks.a.position[0].value[0].includes('v.saved_number'));
const oversized = [{ tracks: { a: { position: [{ value: [Array(2200).fill('123456').join('+'), 0, 0] }] } } }];
assert.equal(extractAnimationConstants(oversized), null, 'replacement cannot exceed the interpreter source limit');
const inactive = [
  {
    tracks: {
      a: {
        transitions: {
          position: [
            {
              type: 'custom',
              curve: {
                expressions: ['123456*x', '123456*x', '123456*x'],
                sharedExpression: '123456*x',
                shared: true
              }
            }
          ]
        }
      }
    }
  }
];
assert.equal(extractAnimationConstants(inactive), null, 'inactive XYZ copies never count as repeated uses');

// Compact generated sources must stay equivalent for every built-in family,
// across whole intervals and cuts through both halves of InOut curves.
const runtime = new MolangRuntime();
let compactLength = 0;
for (const type of EASING_TYPES.filter((type) => type !== 'catmullrom'))
  for (const domain of [
    [0, 1],
    [0.13, 0.87],
    [0, 0.43],
    [0.48148148148148, 1]
  ]) {
    const source = { type, args: [], points: [{ value: [0, 0, 0] }, { value: [1, 1, 1] }] };
    const curve = { source, domain };
    const text = easingFunctionSource(curve);
    const first = domain[0] === 0 ? 0 : easingProgress(type, domain[0]),
      last = domain[1] === 1 ? 1 : easingProgress(type, domain[1]);
    if (Math.abs(last - first) <= 1e-10) {
      assert.equal(text, null);
      continue;
    }
    for (const x of [0, 0.01, 0.123, 0.49, 0.5, 0.75, 0.999, 1]) {
      runtime.setQueries({ key_frame_lerp_time: x });
      const expected =
        x === 0
          ? 0
          : x === 1
            ? 1
            : (easingProgress(type, domain[0] + (domain[1] - domain[0]) * x) - first) / (last - first);
      const actual = runtime.evaluate(replaceCurveX(text), { fallback: NaN });
      assert.ok(Math.abs(expected - actual) < 1e-8, `${type} ${domain} at ${x}: ${expected} != ${actual}`);
    }
    if (type === 'easeinbounce' && domain[0] > 0.48) compactLength = text.length;
  }
assert.ok(compactLength < 400, `sliced bounce is compact: ${compactLength} characters`);
const generated = {
  generated: true,
  source: { type: 'easeinbounce', args: [], points: [{ value: [0, 0, 0] }, { value: [1, 1, 1] }] },
  domain: [0.48148148148148, 1]
};
const functions = curveFunctionSources(generated);
assert.ok(!functions.sharedExpression.includes('math.abs'), 'fixed denominators carry no runtime fallback');
const generatedProject = new CubeBricksProject({
  formatId: 'bedrock_entity',
  groups: ['a', 'b'].map((uid) => new Group({ uid, name: uid })),
  animations: [
    {
      uid: 'generated',
      length: 24,
      tracks: Object.fromEntries(
        ['a', 'b'].map((uid) => [
          uid,
          {
            position: [
              { frame: 0, value: [1, 0, 0] },
              { frame: 24, value: [15, 0, 0] }
            ],
            transitions: { position: [{ from: 0, to: 24, type: 'custom', curve: structuredClone(generated) }] }
          }
        ])
      )
    }
  ]
});
const generatedResult = extractAnimationConstants(generatedProject.animations);
assert.ok(generatedResult?.count > 0);
const editedProject = new CubeBricksProject({
  ...JSON.parse(generatedProject.serialize()),
  animations: generatedResult.animations,
  molangVariables: generatedResult.variables
});
assert.equal(
  editedProject.animations[0].tracks.a.transitions.position[0].curve.generated,
  false,
  'extraction activates the displayed editable formula'
);
const exportedPreview = createExportedMolangClip(editedProject.animations[0], editedProject.molangVariables);
assert.ok(
  !JSON.stringify(exportedPreview).includes('v.num_'),
  'Molang preview uses the same constant lowering as real export'
);
for (const frame of [0, 0.25, 3.5, 9, 14, 21.25, 23.75, 24]) {
  const originalPose = sampler.sample(generatedProject, generatedProject.animations[0], 'a', frame).position;
  const editedPose = sampler.sample(editedProject, editedProject.animations[0], 'a', frame).position;
  assert.ok(
    originalPose.every((value, axis) => Math.abs(value - editedPose[axis]) < 1e-9),
    'generated cuts retain their original motion after extraction'
  );
}
console.log(
  `Numeric extraction, limits, source safety, persistence, native/BBmodel parity and compact easing passed (Bounce: ${compactLength} chars).`
);
