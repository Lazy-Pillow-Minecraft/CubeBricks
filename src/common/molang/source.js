import { Molang, expressions } from '../../vendor/molang/molang.js';

const negations = new Map();
// Coordinate conversion must negate a program's returned value, not enclose
// assignments and return statements in ordinary arithmetic parentheses.
export function negateMolangSource(source) {
  if (source.startsWith('-(') && source.endsWith(')')) return source.slice(2, -1);
  if (!source.includes(';') && !/^\s*return\b/i.test(source)) return `-(${source})`;
  if (negations.has(source)) return negations.get(source);
  let result = `-(${source})`;
  try {
    if (source.length > 16384) throw Error('Molang source limit');
    const parser = new Molang({}, { useOptimizer: false, useCache: false, keepGroups: true });
    const ast = parser.parse(source),
      pending = [ast];
    if (!parser.getParser().match('EOF', false)) throw Error('Trailing Molang input');
    let count = 0;
    while (pending.length) {
      const node = pending.pop();
      if (++count > 4096) throw Error('Molang structure limit');
      if (node.type === 'ReturnExpression')
        node.setExpressionAt(
          0,
          new expressions.PrefixExpression('MINUS', new expressions.GroupExpression(node.allExpressions[0], '()'))
        );
      pending.push(...node.allExpressions);
    }
    if (ast.type === 'StatementExpression' || ast.type === 'ReturnExpression') result = ast.toString();
  } catch {
    /* Invalid source stays lossless and will be diagnosed by evaluation. */
  }
  if (negations.size >= 256) negations.delete(negations.keys().next().value);
  negations.set(source, result);
  return result;
}

export function upgradeLegacyMolangSign(value) {
  if (typeof value !== 'string' || !value.startsWith('-(') || !value.endsWith(')')) return value;
  const body = value.slice(2, -1);
  return body.includes(';') || /^\s*return\b/i.test(body) ? negateMolangSource(body) : value;
}
