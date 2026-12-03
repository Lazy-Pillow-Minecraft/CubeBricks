import { curveExpressions, sampleCurveSource } from './custom-curve.js';
import { EASING_TYPES } from './easing.js';
import { isFunctionCurve } from './function-curve.js';
import { isDrawingCurve } from './drawing-curve.js';

const ROUNDING = 128 * Number.EPSILON;
const powers = { quad: 2, cubic: 3, quart: 4, quint: 5 };
const close = (a, b) => Math.abs(a - b) <= ROUNDING * Math.max(1, Math.abs(a), Math.abs(b));
const equalPolynomial = (a, b) =>
  Array.from({ length: Math.max(a.length, b.length) }, (_, i) => {
    const left = a[i] || 0,
      right = b[i] || 0;
    // A small but nonzero derivative is still a different curve. Only the
    // constant term may contain rounding from subtracting the endpoint value.
    return i > 0 && (left === 0 || right === 0) ? left === right : close(left, right);
  }).every(Boolean);
const add = (a, b) => Array.from({ length: Math.max(a.length, b.length) }, (_, i) => (a[i] || 0) + (b[i] || 0));
const scale = (a, value) => a.map((number) => number * value);
function compose(polynomial, start, width) {
  let result = [0];
  for (let i = polynomial.length - 1; i >= 0; i--) {
    const next = Array(result.length + 1).fill(0);
    result.forEach((value, axis) => {
      next[axis] += value * start;
      next[axis + 1] += value * width;
    });
    next[0] += polynomial[i];
    result = next;
  }
  return result;
}

function easingPolynomial(type, argument, start, end) {
  if (type === 'linear') return [0, 1];
  const family = Object.keys(powers).find((name) => type.endsWith(name));
  let base;
  if (family) {
    base = Array(powers[family] + 1).fill(0);
    base[base.length - 1] = 1;
  } else if (type.endsWith('back') && (argument === undefined || Number.isFinite(argument))) {
    const n = (argument ?? 1) * 1.70158;
    base = [0, 0, -n, n + 1];
  } else return null;
  if (type.startsWith('easeinout')) {
    const left = scale(compose(base, 0, 2), 0.5),
      right = add([1], scale(compose(base, 2, -2), -0.5));
    if (end <= 0.5) return left;
    if (start >= 0.5) return right;
    return equalPolynomial(left, right) ? left : null;
  }
  return type.startsWith('easeout') ? add([1], scale(compose(base, 1, -1), -1)) : base;
}

function pointValue(point, axis) {
  const value = point.value[point.uniform ? 0 : axis];
  return typeof value === 'number' ? value * (point.uniform ? point.factors[axis] : 1) : undefined;
}
function keyPoint(key, pre = false) {
  return {
    value: (pre && key.pre) || key.value,
    uniform: pre && key.pre ? key.uniformPre : key.uniform,
    factors: (pre && key.pre ? key.uniformPreFactors : key.uniformFactors) || [1, 1, 1]
  };
}

function customPolynomial(curve, a, b, axis, start = 0, end = 1) {
  if (isFunctionCurve(curve) || isDrawingCurve(curve) || !curve.source || !curve.domain) return null;
  const [first, last] = curve.domain,
    width = last - first;
  const polynomial = sourcePolynomial(curve.source, first + width * start, first + width * end, axis);
  if (!polynomial) return null;
  const from = sampleCurveSource(curve.source, first)[axis],
    span = sampleCurveSource(curve.source, last)[axis] - from;
  return Math.abs(span) > 1e-10
    ? add(scale(polynomial, (b - a) / span), [a - (from * (b - a)) / span])
    : add(polynomial, [a - from + (b - a - span) * start, (b - a - span) * (end - start)]);
}
function sourcePolynomial(source, start, end, axis) {
  if (source.type === 'transformed') {
    const polynomial = sourcePolynomial(source.source, start, end, axis);
    return (
      polynomial &&
      add(scale(polynomial, source.scale[axis]), [
        source.offset[axis] + source.linear[axis] * start,
        source.linear[axis] * (end - start)
      ])
    );
  }
  const points = source.points.map((point) => pointValue(point, axis));
  if (!points.every(Number.isFinite)) return null;
  if (source.type === 'custom') return customPolynomial(source.curve, points[0], points[1], axis, start, end);
  if (source.type === 'catmullrom') {
    const [p0, a, b, p3] = points;
    return compose(
      [a, (b - p0) / 2, (2 * p0 - 5 * a + 4 * b - p3) / 2, (-p0 + 3 * a - 3 * b + p3) / 2],
      start,
      end - start
    );
  }
  if (points[0] === points[1] || (source.type === 'hold' && end < 1)) return [points[0]];
  const polynomial = easingPolynomial(source.type, source.args?.[0], start, end);
  return polynomial && add(scale(compose(polynomial, start, end - start), points[1] - points[0]), [points[0]]);
}

// These expressions are constant with respect to the interpolation parameter.
// Queries such as anim_time may still vary from frame to frame. Assignment
// programs and key_frame_lerp_time cannot participate in this proof.
const stable = (value) =>
  typeof value !== 'string' ||
  !/[;=]|\breturn\b|\b(?:query|q)\.key_frame_lerp_time\b|\bmath\.(?:random|random_integer|die_roll|die_roll_integer)\b/i.test(
    value
  );
function affineOn(source, start, end) {
  if (source.type === 'transformed') return affineOn(source.source, start, end);
  if (!source.points.every((point) => point.value.every(stable))) return false;
  if (source.type === 'linear' || (source.type === 'hold' && end < 1)) return true;
  if (source.type !== 'custom') return false;
  if (isFunctionCurve(source.curve) || isDrawingCurve(source.curve) || !source.curve.domain) return false;
  const [first, last] = source.curve.domain;
  return affineOn(source.curve.source, first + (last - first) * start, first + (last - first) * end);
}

function polynomialType(curve, a, b) {
  if ([...curveExpressions(curve)].length) return null;
  let progress = null;
  for (let axis = 0; axis < 3; axis++) {
    const from = pointValue(a, axis),
      to = pointValue(b, axis);
    if (!Number.isFinite(from) || !Number.isFinite(to)) return null;
    const polynomial = customPolynomial(curve, from, to, axis);
    if (!polynomial || !polynomial.every(Number.isFinite)) return null;
    if (from === to) {
      if (!equalPolynomial(polynomial, [from])) return null;
      continue;
    }
    const normalized = scale(add(polynomial, [-from]), 1 / (to - from));
    if (progress && !equalPolynomial(progress, normalized)) return null;
    progress = normalized;
  }
  if (!progress || equalPolynomial(progress, [0, 1])) return { type: 'linear', args: [] };
  for (const family of Object.keys(powers))
    for (const mode of ['in', 'out']) {
      const type = `ease${mode}${family}`;
      if (equalPolynomial(progress, easingPolynomial(type, undefined, 0, 1))) return { type, args: [] };
    }
  // Restricted Back curves remain cubics, but generally need a new overshoot.
  // Coefficients, rather than sampled points, prove the entire interval equal.
  for (const mode of ['in', 'out']) {
    const argument = (mode === 'in' ? -(progress[2] || 0) : (progress[3] || 0) - 1) / 1.70158;
    const type = `ease${mode}back`;
    if (equalPolynomial(progress, easingPolynomial(type, argument, 0, 1))) return { type, args: [argument] };
  }
  return null;
}

function constantOutput(curve, a, b) {
  if ([...curveExpressions(curve)].length) return false;
  const [start, end] = curve.domain;
  const first = sampleCurveSource(curve.source, start),
    last = sampleCurveSource(curve.source, end);
  for (let axis = 0; axis < 3; axis++) {
    const from = pointValue(a, axis),
      to = pointValue(b, axis),
      span = last[axis] - first[axis];
    if (!Number.isFinite(from) || from !== to || !Number.isFinite(span)) return false;
    if (Math.abs(span) > 1e-10) continue; // Zero endpoint distance kills the normalized curve.
    // A zero source span may still hide a loop or overshoot. Only an affine
    // source has no residual left after the linear fallback is subtracted.
    const polynomial = sourcePolynomial(curve.source, start, end, axis);
    if (!polynomial || !equalPolynomial(polynomial, [first[axis], span])) return false;
  }
  return true;
}

function nativeIdentity(curve, a, b) {
  let source = curve.source,
    factors = [1, 1, 1];
  while (source.type === 'transformed') {
    if (source.linear.some((value) => value !== 0)) return null;
    factors = factors.map((value, axis) => value * source.scale[axis]);
    source = source.source;
  }
  if (source.type === 'custom' || source.type === 'catmullrom' || !source.points || !source.args.every(stable))
    return null;
  const [start, end] = curve.domain;
  if (!(start >= 0 && end <= 1 && end > start)) return null;
  let type = source.type,
    fraction = 1;
  const power = /^ease(inout|in|out)(quad|cubic|quart|quint)$/.exec(type);
  if (type === 'hold') {
    if (end !== 1 || !a.value.every(stable) || !b.value.every(stable)) return null;
  } else if (start === 0 && end === 1) {
    // The whole original easing is unchanged.
  } else if (power && start === 0 && (power[1] === 'in' || (power[1] === 'inout' && end <= 0.5))) {
    type = `easein${power[2]}`;
    fraction = power[1] === 'inout' ? (end * 2) ** powers[power[2]] / 2 : end ** powers[power[2]];
  } else if (power && end === 1 && (power[1] === 'out' || (power[1] === 'inout' && start >= 0.5))) {
    type = `easeout${power[2]}`;
    fraction = power[1] === 'inout' ? ((1 - start) * 2) ** powers[power[2]] / 2 : (1 - start) ** powers[power[2]];
  } else if (type.startsWith('easeinout') && ((start === 0 && end === 0.5) || (start === 0.5 && end === 1))) {
    type = `ease${start === 0 ? 'in' : 'out'}${type.slice('easeinout'.length)}`;
    fraction = 0.5;
    // Bounce's endpoint identities require its parameter's valid branch.
    if (
      type.endsWith('bounce') &&
      !(source.args[0] === undefined || (typeof source.args[0] === 'number' && source.args[0] >= 0))
    )
      return null;
  } else return null;
  if (!EASING_TYPES.includes(type)) return null;
  const boundaries = [...curveExpressions(curve)].length
    ? null
    : [sampleCurveSource(curve.source, start), sampleCurveSource(curve.source, end)];
  for (let axis = 0; axis < 3; axis++) {
    const from = pointValue(source.points[0], axis),
      to = pointValue(source.points[1], axis);
    if (!Number.isFinite(from) || !Number.isFinite(to)) return null;
    // A zero source span follows a linear fallback. It can use a different
    // easing only when the actual endpoints are identical on this axis.
    const referenceSpan = (to - from) * factors[axis] * fraction;
    const span = boundaries ? boundaries[1][axis] - boundaries[0][axis] : referenceSpan;
    const actualA = pointValue(a, axis),
      actualB = pointValue(b, axis);
    const same =
      Number.isFinite(actualA) && Number.isFinite(actualB)
        ? actualA === actualB
        : JSON.stringify([a.value[a.uniform ? 0 : axis], a.uniform ? a.factors[axis] : 1]) ===
          JSON.stringify([b.value[b.uniform ? 0 : axis], b.uniform ? b.factors[axis] : 1]);
    if (Math.abs(span) <= 1e-10 && (span !== 0 || referenceSpan !== 0 || !same)) return null;
  }
  return { type, args: structuredClone(source.args) };
}

export function simplifyCustomTransition(segment, left, right) {
  if (
    segment.type !== 'custom' ||
    isFunctionCurve(segment.curve) ||
    !segment.curve?.source ||
    !segment.curve.domain ||
    !left ||
    !right
  )
    return segment;
  const curve = segment.curve,
    a = keyPoint(left),
    b = keyPoint(right, true);
  const native = affineOn(curve.source, ...curve.domain)
    ? { type: 'linear', args: [] }
    : nativeIdentity(curve, a, b) ||
      (constantOutput(curve, a, b) ? { type: 'linear', args: [] } : null) ||
      polynomialType(curve, a, b);
  if (!native) return segment;
  const { curve: removed, ...rest } = segment;
  return { ...rest, ...native };
}

export function curveProgressPolynomial(curve, axis) {
  if (!curve?.source || !curve.domain || [...curveExpressions(curve)].length) return null;
  return customPolynomial(curve, 0, 1, axis);
}
