import { customCurveFormula } from './custom-curve-export.js';
import { curveProgressPolynomial } from './curve-simplify.js';
import { constantCurveSourceAxis, sampleCurveSource } from './custom-curve.js';
import { easingFunctionSource } from './easing-function-source.js';

const generated = new WeakMap();
function polynomialSource(coefficients) {
  const number = (value) => {
    const [mantissa, exponent] = String(value).split('e');
    return exponent === undefined ? mantissa : `(${mantissa}*math.pow(10,${Number(exponent)}))`;
  };
  const values = [...coefficients];
  values[0] = 0;
  while (values.length > 1 && values.at(-1) === 0) values.pop();
  let result = number(values.at(-1));
  for (let i = values.length - 2; i >= 0; i--)
    result = `${result === '1' ? 'x' : `(${result})*x`}${values[i] === 0 ? '' : `+(${number(values[i])})`}`;
  return result;
}

function commonEasingCurve(curve) {
  let source = curve.source;
  while (source?.type === 'transformed' && source.linear.every((value) => value === 0)) source = source.source;
  if (
    !source ||
    ['transformed', 'custom', 'catmullrom'].includes(source.type) ||
    !source.points.every((point) => point.value.every(Number.isFinite)) ||
    !source.args.every(Number.isFinite)
  )
    return null;
  const unit = {
    source: { type: source.type, args: source.args, points: [0, 1].map((value) => ({ value: [value, value, value] })) },
    domain: curve.domain
  };
  const first = sampleCurveSource(unit.source, curve.domain[0])[0],
    last = sampleCurveSource(unit.source, curve.domain[1])[0];
  if (last === first && ['step', 'hold'].includes(source.type))
    return { ...unit, source: { ...unit.source, type: 'linear' }, domain: [0, 1] };
  if (Math.abs(last - first) <= 1e-10) return null;
  const before = sampleCurveSource(curve.source, curve.domain[0]),
    after = sampleCurveSource(curve.source, curve.domain[1]);
  // Flat axes do not constrain easing. A real zero-span loop, however, carries
  // an axis-specific residual and cannot be replaced by a shared unit curve.
  return before.every(
    (value, axis) =>
      Math.abs(after[axis] - value) > 1e-10 || Number.isFinite(constantCurveSourceAxis(curve.source, axis))
  )
    ? unit
    : null;
}

function commonPolynomial(curve, polynomials) {
  const moving = polynomials.filter((_, axis) => !Number.isFinite(constantCurveSourceAxis(curve.source, axis)));
  if (!moving.length) return [0, 1];
  if (moving.some((value) => !value)) return null;
  const reference = moving[0];
  const equivalent = (polynomial) =>
    Array.from({ length: Math.max(polynomial.length, reference.length) }, (_, i) => {
      if (i === 0) return true;
      const a = polynomial[i] || 0,
        b = reference[i] || 0;
      return a === 0 || b === 0
        ? a === b
        : Math.abs(a - b) <= 128 * Number.EPSILON * Math.max(1, Math.abs(a), Math.abs(b));
    }).every(Boolean);
  return moving.every(equivalent) ? reference : null;
}

export function curveFunctionSources(curve) {
  if (!curve) return { expressions: ['x', 'x', 'x'], sharedExpression: 'x', shared: true, separateInitialized: false };
  // Re-evaluate old generated defaults, but never override a user's mode or
  // saved independent expressions after they have edited/toggled the curve.
  if (curve.expressions?.length && (!curve.generated || !curve.source))
    return {
      expressions: curve.expressions,
      sharedExpression: curve.sharedExpression,
      shared: curve.shared !== false,
      separateInitialized: curve.separateInitialized ?? curve.shared === false
    };
  if (!generated.has(curve)) {
    // Unit endpoints produce the easing function, never the model's movement
    // values. The chart maps this function to the real keyframe values later.
    const polynomials = [0, 1, 2].map((axis) => curveProgressPolynomial(curve, axis));
    const common = commonEasingCurve(curve),
      polynomial = common ? curveProgressPolynomial(common, 0) : commonPolynomial(curve, polynomials);
    const compact = common && easingFunctionSource(common);
    const fallback =
      !compact && polynomials.some((value) => !value) ? customCurveFormula(curve, 'x', [0, 0, 0], [1, 1, 1]) : [];
    const expressions = polynomials.map((polynomial, axis) =>
      polynomial ? polynomialSource(polynomial) : compact || fallback[axis]
    );
    const sharedExpression = polynomial
      ? polynomialSource(polynomial)
      : compact
        ? compact
        : expressions.every((value) => value === expressions[0])
          ? expressions[0]
          : undefined;
    const shared = sharedExpression !== undefined;
    generated.set(curve, { expressions, shared, sharedExpression, separateInitialized: !shared });
  }
  return generated.get(curve);
}

export function materializeCurveFunctions(track, channel) {
  for (const segment of track.transitions?.[channel] || [])
    if (segment.type === 'custom' && segment.curve && !segment.curve.expressions) {
      const functions = curveFunctionSources(segment.curve);
      // The editable formula describes the same easing as the original recipe.
      // Retain the cheaper analytic evaluator until the user actually edits it.
      Object.assign(segment.curve, { ...functions, version: 2, generated: true });
    }
}
