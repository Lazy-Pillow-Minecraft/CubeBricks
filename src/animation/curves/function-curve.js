import { molangTokens } from '../../common/molang/syntax.js';
import {
  constantCurveProfile,
  matchingCurveEndpoints,
  sampledCurvePeak,
  CURVE_ENDPOINT_PROBE
} from './function-curve-peak.js';
import { isDrawingCurve } from './drawing-curve.js';

export const isFunctionCurve = (curve) =>
  Boolean(curve?.expressions?.length && !curve.generated && !isDrawingCurve(curve));
export const functionCurveSource = (curve, axis) =>
  (curve.shared === false ? curve.expressions[axis] : (curve.sharedExpression ?? curve.expressions[0])) ?? 'x';
export const createFunctionCurve = () => ({
  version: 2,
  expressions: ['x', 'x', 'x'],
  sharedExpression: 'x',
  shared: true,
  separateInitialized: false,
  peakOffset: 0
});
// Switching sharing never overwrites the inactive set of peak mappings. Old
// scalar-only projects inherit their existing value on every independent axis.
export const functionPeakOffset = (curve, axis) => {
  const value = curve.shared === false ? (curve.peakOffsets?.[axis] ?? curve.peakOffset) : curve.peakOffset;
  return Number.isFinite(value) ? value : 0;
};

export function stationaryCurveAxes(track, channel, from, to) {
  const left = track?.[channel]?.find((key) => key.frame === from),
    right = track?.[channel]?.find((key) => key.frame === to);
  if (!left || !right) return [];
  const values = (key, pre = false) => {
    const value = (pre && key.pre) || key.value,
      uniform = pre && key.pre ? key.uniformPre : key.uniform;
    const factors = (pre && key.pre ? key.uniformPreFactors : key.uniformFactors) || [1, 1, 1];
    return [0, 1, 2].map((axis) =>
      typeof value[uniform ? 0 : axis] === 'number'
        ? value[uniform ? 0 : axis] * (uniform ? factors[axis] : 1)
        : `${value[uniform ? 0 : axis]}:${uniform ? factors[axis] : 1}`
    );
  };
  const a = values(left),
    b = values(right, true);
  return [0, 1, 2].filter((axis) => a[axis] === b[axis]);
}

// Keep both sets in project data. Sharing is a mode switch, never a destructive
// replacement of the inactive XYZ functions (or of the common expression).
export function setFunctionSharing(curve, sources, shared, axis = 0) {
  const next = { ...curve, ...sources, expressions: [...sources.expressions], version: 2, generated: false, shared };
  if (shared) {
    next.sharedExpression ??= sources.expressions[axis];
    next.peakOffset ??= functionPeakOffset(curve, axis);
  } else {
    // Keep both the common value and the cached XYZ values when switching.
    next.peakOffset ??= 0;
    next.peakOffsets ??= [0, 1, 2].map((index) => functionPeakOffset({ ...curve, shared: sources.shared }, index));
    if (!sources.separateInitialized) next.expressions = [0, 1, 2].map(() => functionCurveSource(sources, 0));
    next.separateInitialized = true;
  }
  return next;
}

export function setFunctionSource(curve, sources, axis, source) {
  const next = { ...curve, ...sources, expressions: [...sources.expressions], version: 2, generated: false };
  if (sources.shared) next.sharedExpression = source;
  else {
    next.expressions[axis] = source;
    next.separateInitialized = true;
  }
  return next;
}

// Substitute the local parameter only. Variable members, strings and comments
// containing x retain their original meaning.
export function replaceCurveX(source, value = 'query.key_frame_lerp_time') {
  for (const token of molangTokens(source).reverse())
    if (token.kind === 'name' && token.text.toLowerCase() === 'x')
      source = source.slice(0, token.start) + `(${value})` + source.slice(token.end);
  return source;
}

export function sampleFunctionProgress(curve, x, read, { equalEndpoints = [] } = {}) {
  x = Math.max(0, Math.min(1, x));
  const cache = new Map(),
    issues = [];
  const values = [0, 1, 2].map((axis) => {
    const source = functionCurveSource(curve, axis);
    if (cache.has(source)) {
      const cached = cache.get(source);
      return x === 1 && cached.closed && equalEndpoints[axis] ? 0 : cached.value;
    }
    const program = replaceCurveX(source);
    const profile = constantCurveProfile(program);
    const first = profile?.first ?? read(program, axis, 0),
      last = profile?.last ?? read(program, axis, 1);
    const middle = profile ? 0 : read(program, axis, 0.5);
    const probe = profile ? 0 : read(program, axis, CURVE_ENDPOINT_PROBE);
    const closed = profile?.closed ?? matchingCurveEndpoints(first, last, middle, probe);
    const peak = closed ? (profile?.peak ?? sampledCurvePeak((value) => read(program, axis, value), first)) : 0;
    const current = read(program, axis, x);
    const span = last - first;
    let value = x;
    if (![first, last, current, span, peak].every(Number.isFinite))
      issues.push({ axis, key: 'ui.animation-custom-nonfinite' });
    else
      value = x === 0 ? 0 : x === 1 ? 1 : closed ? (peak > 0 ? (current - first) / peak : 0) : (current - first) / span;
    if (!Number.isFinite(value)) {
      value = x;
      issues.push({ axis, key: 'ui.animation-custom-nonfinite' });
    }
    // A shared function can drive both returning and non-returning axes. Cache
    // its shape, then apply each axis's endpoint rule independently.
    cache.set(source, { value, closed });
    return x === 1 && closed && equalEndpoints[axis] ? 0 : value;
  });
  return { values, issues };
}
