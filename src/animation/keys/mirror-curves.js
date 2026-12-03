import { negateMolangSource } from '../../common/molang/source.js';
import { curveFunctionSources } from '../curves/curve-function-sources.js';
import { functionCurveSource } from '../curves/function-curve.js';

const flipped = (value, sign) =>
  sign > 0 ? value : typeof value === 'number' ? (value === 0 ? 0 : -value) : negateMolangSource(value);

export function mirrorAnimationVector(value, signs) {
  return value?.map((component, axis) => flipped(component, signs[axis]));
}

export function mirrorAnimationKey(key, signs) {
  const copy = structuredClone(key);
  if (signs.every((sign) => sign === 1)) return copy;
  copy.value = mirrorAnimationVector(copy.value, signs);
  if (copy.pre) copy.pre = mirrorAnimationVector(copy.pre, signs);
  if (copy.inactivePost) copy.inactivePost = mirrorAnimationKey(copy.inactivePost, signs);
  for (const [uniform, factors] of [
    ['uniform', 'uniformFactors'],
    ['uniformPre', 'uniformPreFactors']
  ])
    if (copy[uniform])
      copy[factors] = (copy[factors] || [1, 1, 1]).map((factor, axis) => (factor * signs[axis]) / signs[0]);
  return copy;
}

// Normalized easing is unchanged by reflection. Physical residuals (independent
// drawing handles, zero-span peak mappings and analytic source values) change
// sign along with their channel. Keep inactive editor-mode caches consistent.
export function mirrorAnimationCurve(original, signs) {
  const curve = structuredClone(original);
  if (signs.every((sign) => sign === 1)) return curve;
  const visitSource = (source) => {
    if (!source) return;
    if (source.source) visitSource(source.source);
    for (const point of source.points || []) {
      point.value = mirrorAnimationVector(point.value, signs);
      if (point.uniform)
        point.factors = (point.factors || [1, 1, 1]).map((factor, axis) => (factor * signs[axis]) / signs[0]);
    }
    if (source.linear) source.linear = mirrorAnimationVector(source.linear, signs);
    if (source.offset) source.offset = mirrorAnimationVector(source.offset, signs);
    if (source.curve) visit(source.curve);
  };
  const visit = (value) => {
    visitSource(value.source);
    for (const profile of Object.values(value.drawings || {}))
      for (const [axis, definition] of (profile.axes || []).entries()) {
        if (!definition) continue;
        for (const field of ['handles', 'points'])
          if (definition[field]) definition[field] = definition[field].map(([x, y]) => [x, y * signs[axis]]);
      }
    if (value.shared === false)
      value.peakOffsets = mirrorAnimationVector(value.peakOffsets || signs.map(() => value.peakOffset || 0), signs);
    else if (value.peakOffsets) value.peakOffsets = mirrorAnimationVector(value.peakOffsets, signs);
    if (value.shared !== false && value.peakOffset) {
      // A single physical amplitude cannot have different axis signs. Keep the
      // common formula cached, and use identical functions with XYZ amplitudes.
      const source = functionCurveSource(value, 0);
      value.expressions = [source, source, source];
      value.peakOffsets = signs.map((sign) => sign * value.peakOffset);
      value.shared = false;
      value.separateInitialized = true;
    }
    if (value.generated && value.source) Object.assign(value, curveFunctionSources(value));
  };
  if (curve) visit(curve);
  return curve;
}
