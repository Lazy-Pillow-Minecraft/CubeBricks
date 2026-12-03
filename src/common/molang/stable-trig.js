import { Molang } from '../../vendor/molang/molang.js';

const cache = new Map();
const deterministic = new Set([
  'abs',
  'acos',
  'asin',
  'atan',
  'atan2',
  'ceil',
  'clamp',
  'cos',
  'exp',
  'floor',
  'hermite_blend',
  'inverse_lerp',
  'lerp',
  'lerp_rotate',
  'ln',
  'max',
  'min',
  'min_angle',
  'mod',
  'pow',
  'round',
  'sin',
  'sqrt',
  'trunc'
]);
function pure(node) {
  if (node.type === 'FunctionExpression')
    return (
      deterministic.has(
        node.name
          .toString()
          .toLowerCase()
          .replace(/^math\./, '')
      ) &&
      /^math\./i.test(node.name.toString()) &&
      node.args.every(pure)
    );
  if (node.type === 'GenericOperatorExpression' && node.operator === '=') return false;
  return (
    [
      'NumberExpression',
      'NameExpression',
      'ArrayAccessExpression',
      'GenericOperatorExpression',
      'PrefixExpression',
      'GroupExpression',
      'TernaryExpression'
    ].includes(node.type) && node.allExpressions.every(pure)
  );
}

// Protect exact trig zeros in native exports before roots amplify their
// rounding residue. Only pure arguments may be repeated in the zero test.
export function stabilizeMolangTrig(source) {
  if (typeof source !== 'string' || !/\bmath\.(sin|cos)\s*\(/i.test(source)) return source;
  if (cache.has(source)) return cache.get(source);
  let result = source;
  try {
    if (source.length > 16384) return source;
    const parser = new Molang({}, { useOptimizer: false, useCache: false, keepGroups: true });
    const ast = parser.parse(source);
    if (!parser.getParser().match('EOF', false)) return source;
    let count = 0;
    function visit(node) {
      if (++count > 4096) throw Error('Molang structure limit');
      node.allExpressions.forEach(visit);
      if (node.type !== 'FunctionExpression' || node.args.length !== 1 || !pure(node.args[0])) return;
      const name = node.name.toString().toLowerCase();
      if (!['math.sin', 'math.cos'].includes(name)) return;
      const argument = node.args[0].toString(),
        raw = `${name}(${argument})`;
      const phase = name === 'math.sin' ? `(${argument})` : `((${argument})-90)`;
      const replacement = `(math.mod(${phase},180)==0?0:${raw})`;
      if (replacement.length > 16384) throw Error('Molang source limit');
      node.toString = () => replacement;
    }
    visit(ast);
    result = ast.toString();
  } catch {
    /* Invalid input remains intact for the regular diagnostics. */
  }
  if (cache.size >= 256) cache.delete(cache.keys().next().value);
  cache.set(source, result);
  return result;
}
