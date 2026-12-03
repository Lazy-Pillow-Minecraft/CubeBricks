import { easingProgress } from './easing.js';
import {
  isFunctionCurve,
  sampleFunctionProgress,
  replaceCurveX,
  functionCurveSource,
  functionPeakOffset
} from './function-curve.js';
import { isDrawingCurve, drawingExpression, drawingShared, drawingDefinition, sampleDrawing } from './drawing-curve.js';

const EPSILON = 1e-10;
const point = (key, pre = false) => ({
  value: structuredClone((pre && key.pre) || key.value),
  uniform: Boolean(pre && key.pre ? key.uniformPre : key.uniform),
  factors: [...((pre && key.pre ? key.uniformPreFactors : key.uniformFactors) || [1, 1, 1])]
});

// A custom segment is an analytic slice of an immutable source curve. Its
// endpoints still belong to the actual keys, so editing a key reshapes both
// sides without changing the source's easing, spline controls or domain.
export function captureCurveSource(keys, segments, index) {
  const segment = segments[index],
    left = keys[index],
    right = keys[index + 1];
  return {
    type: segment.type,
    args: structuredClone(segment.args || []),
    points:
      segment.type === 'catmullrom'
        ? [point(keys[index - 1] || left), point(left), point(right, true), point(keys[index + 2] || right, true)]
        : [point(left), point(right, true)],
    ...(segment.type === 'custom' ? { curve: structuredClone(segment.curve) } : {})
  };
}

function vector(point, u, read) {
  const values = point.value.map((value, axis) => (typeof value === 'string' ? read(value, axis, u) : value));
  return point.uniform ? values.map((_, axis) => values[0] * point.factors[axis]) : values;
}

export function sampleCurveSource(source, u, read, cache = new WeakMap(), options) {
  let samples = cache.get(source);
  if (!samples) cache.set(source, (samples = new Map()));
  if (!samples.has(u)) samples.set(u, evaluateSource(source, u, read, cache, options));
  return samples.get(u);
}

export function constantCurveSourceAxis(source, axis) {
  if (!source || (source.type === 'custom' && (isFunctionCurve(source.curve) || isDrawingCurve(source.curve))))
    return undefined;
  if (source.type === 'transformed') {
    const base = constantCurveSourceAxis(source.source, axis);
    return Number.isFinite(base) && source.linear[axis] === 0
      ? base * source.scale[axis] + source.offset[axis]
      : undefined;
  }
  const values = source.points.map((point) =>
    point.uniform ? point.value[0] * point.factors[axis] : point.value[axis]
  );
  if (!values.every((value) => Number.isFinite(value) && value === values[0])) return undefined;
  return source.type !== 'custom' || Number.isFinite(constantCurveSourceAxis(source.curve.source, axis))
    ? values[0]
    : undefined;
}

function evaluateSource(source, u, read, cache, options) {
  if (source.type === 'transformed')
    return sampleCurveSource(source.source, u, read, cache, options).map(
      (value, axis) => value * source.scale[axis] + u * source.linear[axis] + source.offset[axis]
    );
  const points = source.points.map((point) => vector(point, u, read));
  if (u === 0) return points[source.type === 'catmullrom' ? 1 : 0];
  if (u === 1) return points[source.type === 'catmullrom' ? 2 : 1];
  if (source.type === 'custom') return sampleCustomCurve(source.curve, u, points[0], points[1], read, cache, options);
  if (source.type === 'catmullrom') {
    const [p0, a, b, p3] = points;
    return a.map(
      (value, axis) =>
        0.5 *
        (2 * value +
          (-p0[axis] + b[axis]) * u +
          (2 * p0[axis] - 5 * value + 4 * b[axis] - p3[axis]) * u * u +
          (-p0[axis] + 3 * value - 3 * b[axis] + p3[axis]) * u * u * u)
    );
  }
  const argument = typeof source.args[0] === 'string' ? read(source.args[0], 0, u) : source.args[0];
  const progress = easingProgress(source.type, u, argument);
  return points[0].map((value, axis) => value + (points[1][axis] - value) * progress);
}

export function sampleCustomCurve(curve, u, a, b, read, cache = new WeakMap(), options) {
  if (isDrawingCurve(curve)) {
    if (u <= 0) return [...a];
    if (u >= 1) return [...b];
    if (options?.nativeCurves)
      return a.map(
        (value, axis) =>
          value +
          (b[axis] - value) * u +
          sampleDrawing(drawingDefinition(curve, axis), curve.editorMode, u) *
            (drawingShared(curve) ? b[axis] - value : 1)
      );
    // These modes always execute the fitted Molang, independently of the
    // project's optional exported-Molang preview for other easing types.
    const sampled = new Map();
    return a.map((value, axis) => {
      const source = drawingExpression(curve, axis, 'query.key_frame_lerp_time');
      if (!sampled.has(source)) sampled.set(source, read(source, axis, u));
      return value + (b[axis] - value) * u + sampled.get(source) * (drawingShared(curve) ? b[axis] - value : 1);
    });
  }
  if (isFunctionCurve(curve)) {
    if (u <= 0) return [...a];
    if (u >= 1) return [...b];
    const progress = sampleFunctionProgress(curve, u, read, {
      equalEndpoints: a.map((value, axis) => value === b[axis])
    }).values;
    const mapped = a.map(
      (value, axis) => value + (b[axis] === value ? functionPeakOffset(curve, axis) : b[axis] - value) * progress[axis]
    );
    if (!curve.source || !curve.domain) return mapped;
    // Older zero-span slices carry an additive residual. Keep that mapping
    // separate from the editable, normalized easing function.
    const first = sampleCurveSource(curve.source, curve.domain[0], read, cache, options);
    const last = sampleCurveSource(curve.source, curve.domain[1], read, cache, options);
    return a.map((value, axis) =>
      (b[axis] === value && functionPeakOffset(curve, axis) !== 0) ||
      Math.abs(last[axis] - first[axis]) > EPSILON ||
      Number.isFinite(constantCurveSourceAxis(curve.source, axis))
        ? mapped[axis]
        : value + (b[axis] - value) * u + progress[axis] - u
    );
  }
  if (!curve?.source || !curve.domain) return a.map((value, axis) => value + (b[axis] - value) * u);
  const [start, end] = curve.domain;
  const first = sampleCurveSource(curve.source, start, read, cache, options),
    last = sampleCurveSource(curve.source, end, read, cache, options);
  const current = sampleCurveSource(curve.source, start + (end - start) * u, read, cache, options);
  return current.map((value, axis) => {
    const span = last[axis] - first[axis];
    // A bounce or spline can return to the same value while moving in between.
    // Retain that residual rather than dividing by zero or flattening the arc.
    return Math.abs(span) > EPSILON
      ? a[axis] + ((b[axis] - a[axis]) * (value - first[axis])) / span
      : a[axis] + (b[axis] - a[axis]) * u + value - first[axis] - span * u;
  });
}

export function* curveExpressions(curve, options) {
  if (isDrawingCurve(curve)) {
    if (!options?.nativeCurves)
      yield* new Set([0, 1, 2].map((axis) => drawingExpression(curve, axis, 'query.key_frame_lerp_time')));
    return;
  }
  if (isFunctionCurve(curve))
    for (const value of new Set(curve.shared === false ? curve.expressions : [functionCurveSource(curve, 0)]))
      yield replaceCurveX(value);
  const visit = function* (source) {
    if (!source) return;
    if (source.source) yield* visit(source.source);
    for (const point of source.points || [])
      for (const value of point.value) if (typeof value === 'string') yield value;
    for (const value of source.args || []) if (typeof value === 'string') yield value;
    if (source.curve) yield* curveExpressions(source.curve, options);
  };
  yield* visit(curve?.source);
}

function compactSource(source) {
  if (
    source.type !== 'custom' ||
    isFunctionCurve(source.curve) ||
    isDrawingCurve(source.curve) ||
    !source.curve?.source ||
    [...curveExpressions(source.curve)].length ||
    source.points.some((point) => point.value.some((value) => typeof value !== 'number'))
  )
    return null;
  const {
    source: base,
    domain: [start, end]
  } = source.curve;
  const first = sampleCurveSource(base, start),
    last = sampleCurveSource(base, end);
  const a = vector(source.points[0]),
    b = vector(source.points[1]);
  const scale = [],
    linear = [],
    offset = [];
  for (let axis = 0; axis < 3; axis++) {
    const span = last[axis] - first[axis];
    const s = Math.abs(span) > EPSILON ? (b[axis] - a[axis]) / span : 1;
    const l = Math.abs(span) > EPSILON ? 0 : (b[axis] - a[axis] - span) / (end - start);
    const o = a[axis] - first[axis] * s - start * l;
    scale.push(s * (base.type === 'transformed' ? base.scale[axis] : 1));
    linear.push(l + s * (base.type === 'transformed' ? base.linear[axis] : 0));
    offset.push(o + s * (base.type === 'transformed' ? base.offset[axis] : 0));
  }
  return {
    source: { type: 'transformed', source: base.type === 'transformed' ? base.source : base, scale, linear, offset },
    domain: [start, end]
  };
}

export function sliceCurve(source, start, end) {
  // Repeated numeric splits stay flat and small, including after Shift inserts.
  // Expressions retain their source programs instead of freezing game queries.
  const compact = compactSource(source);
  return compact
    ? {
        version: 1,
        source: structuredClone(compact.source),
        domain: [start, end].map((u) => compact.domain[0] + (compact.domain[1] - compact.domain[0]) * u)
      }
    : { version: 1, source: structuredClone(source), domain: [start, end] };
}
