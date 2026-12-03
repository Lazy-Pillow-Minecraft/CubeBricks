import { Molang } from '../../vendor/molang/molang.js';
import { easingFormula } from './easing.js';
import { sampleCurveSource } from './custom-curve.js';

// Molang has no exponent literals. Preserve the complete double rather than
// rounding a small slice denominator before normalizing it a second time.
const number = (value) => {
  const [mantissa, exponent] = String(value).split('e');
  return exponent === undefined ? mantissa : `(${mantissa}*math.pow(10,${Number(exponent)}))`;
};

// Only used on our own easing formulas, never on user programs. Evaluate pure
// numeric subtrees (including fixed Bounce coefficients), keeping every term
// which depends on the local time or an external value intact.
function foldConstants(source) {
  const parser = new Molang({}, { useOptimizer: false, useCache: false, keepGroups: true });
  const tree = parser.parse(source),
    constants = new Map();
  function visit(node) {
    node.allExpressions.forEach(visit);
    const children = node.allExpressions;
    const pure =
      node.type === 'NumberExpression' ||
      (['PrefixExpression', 'GroupExpression', 'GenericOperatorExpression'].includes(node.type) &&
        node.operator !== '=' &&
        children.every((child) => constants.has(child))) ||
      (node.type === 'FunctionExpression' &&
        /^math\./i.test(String(node.name)) &&
        node.args.every((child) => constants.has(child)));
    if (!pure) return;
    const value = Number(node.eval());
    if (!Number.isFinite(value)) return;
    constants.set(node, value);
    node.toString = () => (value < 0 ? `(${number(value)})` : number(value));
  }
  visit(tree);
  return tree.toString();
}

export function easingFunctionSource(curve) {
  const [start, end] = curve.domain;
  if (!(start >= 0 && start < end && end <= 1)) return null;
  const first = sampleCurveSource(curve.source, start)[0],
    last = sampleCurveSource(curve.source, end)[0];
  const span = last - first;
  if (!Number.isFinite(span) || Math.abs(span) <= 1e-10) return null;
  const full = start === 0 && end === 1,
    local = full ? 'x' : 'temp.cb_u';
  const argument = curve.source.args[0];
  const eased = foldConstants(easingFormula(curve.source.type, local, argument));
  const shifted = first === 0 ? eased : `(${eased})-(${number(first)})`;
  const normalized = span === 1 ? shifted : `(${shifted})/(${number(span)})`;
  // Endpoint guards matter for discontinuous easing (e.g. exponential / hold).
  // The fixed span needs no runtime fallback or model-space compensation.
  const result = `x<=0?0:x>=1?1:(${normalized})`;
  return full ? result : `${local}=${number(start)}+(${number(end - start)})*x;return ${result};`;
}
