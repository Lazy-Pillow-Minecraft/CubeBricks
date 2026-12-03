import assert from 'node:assert/strict';
import { EASING_TYPES, easingArgument } from '../../../src/animation/curves/easing.js';
import { sampleChannel } from '../../../src/animation/keys/keyframes.js';
import { captureCurveSource, sliceCurve } from '../../../src/animation/curves/custom-curve.js';
import { simplifyCustomTransition } from '../../../src/animation/curves/curve-simplify.js';
import { createAnimationPoseSampler } from '../../../src/animation/preview/pose-sampler.js';

const point = (frame, value) => ({ frame, value });
const make = (
  type,
  start,
  end,
  {
    args = [easingArgument(type)?.value].filter((value) => value !== undefined),
    shift = false,
    values = [
      [0, 4, -8],
      [24, 16, 2]
    ]
  } = {}
) => {
  const keys = [point(0, values[0]), point(1, values[1])];
  const segment = { from: 0, to: 1, type, args };
  const source = captureCurveSource(keys, [segment], 0);
  const curve = sliceCurve(source, start, end);
  const sampleKeys = [point(0, values[0]), point(1, values[1])];
  const a = shift ? [0, 0, 0] : sampleChannel(sampleKeys, start, 'position', null, null, [segment]);
  const b = sampleChannel(sampleKeys, end, 'position', null, null, [segment]);
  const left = point(0, a),
    right = point(1, b);
  const custom = { from: 0, to: 1, type: 'custom', args: [], curve };
  return { left, right, custom, native: simplifyCustomTransition(custom, left, right) };
};
const verify = ({ left, right, custom, native }, label) => {
  const keys = [left, right],
    probes = [0, Number.EPSILON, 0.00001, 0.01, 0.0731, 0.333333, 0.499999999, 0.5, 0.500000001, 0.9, 0.99999999, 1];
  for (let i = 1; i < 100; i++) probes.push(i / 100);
  for (const u of probes) {
    const a = sampleChannel(keys, u, 'position', null, null, [custom]),
      b = sampleChannel(keys, u, 'position', null, null, [native]);
    a.forEach((value, axis) =>
      assert.ok(
        Math.abs(value - b[axis]) <= 3e-9 * Math.max(1, Math.abs(value)),
        `${label}, u=${u}, axis=${axis}: ${value} != ${b[axis]}`
      )
    );
  }
};

assert.equal(make('linear', 0, 0.3).native.type, 'linear');
assert.equal(make('linear', 0.3, 1).native.type, 'linear');
assert.equal(make('hold', 0, 0.3).native.type, 'linear');
assert.equal(make('hold', 0.3, 1).native.type, 'hold');
for (const family of ['quad', 'cubic', 'quart', 'quint']) {
  assert.equal(make(`easein${family}`, 0, 0.37).native.type, `easein${family}`);
  assert.equal(make(`easeout${family}`, 0.37, 1).native.type, `easeout${family}`);
  assert.equal(make(`easein${family}`, 0.37, 1).native.type, 'custom', 'a suffix is not an ease-in power');
  assert.equal(make(`easeout${family}`, 0, 0.37).native.type, 'custom', 'a prefix is not an ease-out power');
  assert.equal(make(`easeinout${family}`, 0, 0.25).native.type, `easein${family}`);
  assert.equal(make(`easeinout${family}`, 0.75, 1).native.type, `easeout${family}`);
  assert.equal(make(`easeinout${family}`, 0, 0.5).native.type, `easein${family}`);
  assert.equal(make(`easeinout${family}`, 0.5, 1).native.type, `easeout${family}`);
  assert.equal(
    make(`easeinout${family}`, 0.25, 0.75).native.type,
    'custom',
    'crossing the midpoint cannot reuse either half'
  );
  assert.equal(
    make(`easeinout${family}`, 0.1, 0.4).native.type,
    'custom',
    'a shifted subinterval is not generally a power'
  );
}
for (const family of ['sine', 'expo', 'circ', 'elastic', 'bounce', 'back']) {
  assert.equal(make(`easeinout${family}`, 0, 0.5).native.type, `easein${family}`);
  assert.equal(make(`easeinout${family}`, 0.5, 1).native.type, `easeout${family}`);
}
for (const type of EASING_TYPES.filter((type) => type !== 'catmullrom'))
  for (const [start, end] of [
    [0, 0.2],
    [0, 0.5],
    [0.2, 0.8],
    [0.5, 1],
    [0.8, 1],
    [0, 1]
  ])
    for (const shift of [false, true])
      verify(make(type, start, end, { shift }), `${type} [${start},${end}], shift=${shift}`);

// Changing the inserted endpoint to the default must use the same analytic
// identity as an inherited value, even when coordinates amplify rounding.
const fractional = [
  [396.6979195829481, -159.33822048828006, -215.39028151892126],
  [-272.27730955928564, -152.62619708664715, 115.36232149228454]
];
for (const family of ['quad', 'cubic', 'quart', 'quint'])
  for (const mode of ['in', 'out']) {
    const type = `ease${mode}${family}`,
      cut = 0.23382492598611865;
    for (const defaults of [
      [0, 0, 0],
      [1, 1, 1]
    ]) {
      const curve = make(type, mode === 'in' ? 0 : cut, mode === 'in' ? cut : 1, { values: fractional });
      const left = mode === 'out' ? point(0, defaults) : curve.left,
        right = mode === 'in' ? point(1, defaults) : curve.right;
      const native = simplifyCustomTransition(curve.custom, left, right);
      assert.equal(native.type, type, `Shift retains ${type} for a provably identical slice`);
      verify({ ...curve, left, right, native }, `${type} default=${defaults[0]}`);
    }
  }
for (const type of EASING_TYPES) {
  const curve = make(type, 0, 0.75, {
    values: [
      [0, 0, 0],
      [24, 12, -6]
    ]
  });
  const right = point(1, [0, 0, 0]),
    native = simplifyCustomTransition(curve.custom, curve.left, right);
  assert.notEqual(native.type, 'custom', `${type} can use a native easing when Shift leaves a flat segment`);
  verify({ ...curve, right, native }, `flat Shift ${type}`);
}
const flatCrossing = make('easeinoutquart', 0, 0.75, {
  values: [
    [0, 0, 0],
    [24, 12, -6]
  ]
});
assert.equal(simplifyCustomTransition(flatCrossing.custom, flatCrossing.left, point(1, [0, 0, 0])).type, 'linear');

// Per-axis degeneracy can invalidate an otherwise valid easing identity.
assert.equal(
  make('easeinoutsine', 0, 0.5, {
    shift: true,
    values: [
      [3, 8, 0],
      [27, 8, 12]
    ]
  }).native.type,
  'custom'
);
assert.equal(
  make('hold', 0.3, 1, {
    shift: true,
    values: [
      [3, 8, 0],
      [27, 8, 12]
    ]
  }).native.type,
  'custom'
);
const almost = make('easeinoutquad', 0.4999999, 0.5000001);
assert.equal(almost.native.type, 'custom', 'a tiny midpoint crossing still uses the exact custom curve');
assert.equal(
  make('easeinquint', 1e-16, 1).native.type,
  'custom',
  'a nonzero shifted prefix is not discarded as a small numerical error'
);
const n = 1.70158,
  zero = n / (n + 1);
assert.equal(make('easeinback', 0, zero).native.type, 'custom', 'equal endpoints must not erase an overshooting arc');
const hiddenLoop = make('easeinback', 0, zero);
assert.equal(
  simplifyCustomTransition(hiddenLoop.custom, point(0, [0, 0, 0]), point(1, [0, 0, 0])).type,
  'custom',
  'Shift defaults do not erase a zero-span residual loop'
);

// A linear source is affine for ordinary game-time expressions, but not for
// interpolation-dependent expressions or stateful/random programs.
for (const [value, expected] of [
  ['v.offset + q.anim_time', 'linear'],
  ['q.key_frame_lerp_time * q.key_frame_lerp_time', 'custom'],
  ['v.offset = v.offset + 1; return v.offset;', 'custom'],
  ['math.random(0,1)', 'custom']
]) {
  const source = {
    type: 'linear',
    args: [],
    points: [
      { value: [value, 0, 0], factors: [1, 1, 1] },
      { value: [24, 0, 0], factors: [1, 1, 1] }
    ]
  };
  const curve = sliceCurve(source, 0, 0.4),
    custom = { type: 'custom', from: 0, to: 1, args: [], curve };
  assert.equal(simplifyCustomTransition(custom, point(0, [0, 0, 0]), point(1, [10, 0, 0])).type, expected);
}

// Exact midpoint mode changes also remain valid with a live easing parameter.
const source = {
  type: 'easeinoutelastic',
  args: ['v.strength'],
  points: [0, 24].map((value) => ({ value: [value, value / 2, -value], factors: [1, 1, 1] }))
};
const custom = { type: 'custom', from: 0, to: 12, args: [], curve: sliceCurve(source, 0, 0.5) };
const left = point(0, [0, 0, 0]),
  right = point(12, [12, 6, -12]);
const native = simplifyCustomTransition(custom, left, right);
assert.equal(native.type, 'easeinelastic');
assert.deepEqual(native.args, ['v.strength']);
for (const strength of [0.2, 1, 4, 10]) {
  const project = { groups: [{ uid: 'a' }], molangVariables: [{ field: 'v.strength', value: strength }] };
  const clip = (segment) => ({
    uid: 'c',
    fps: 24,
    tracks: { a: { position: [left, right], transitions: { position: [segment] } } }
  });
  const a = createAnimationPoseSampler(),
    b = createAnimationPoseSampler();
  for (const frame of [0, 1, 3, 7, 11, 12])
    assert.ok(
      a
        .sample(project, clip(custom), 'a', frame)
        .position.every(
          (value, axis) => Math.abs(value - b.sample(project, clip(native), 'a', frame).position[axis]) < 1e-8
        )
    );
}
console.log(
  'Curve simplification: analytic identities, polynomial coefficients, both easing halves, midpoint crossings, degenerate axes and Molang guards passed.'
);
