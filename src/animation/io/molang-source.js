import { molangTokens } from '../../common/molang/syntax.js';
import { Molang } from '../../vendor/molang/molang.js';

// BB's parser treats .5 as a variable, and does not understand scientific
// notation. Rewrite numeric tokens only; names and quoted strings stay intact.
export function portableMolangSource(source) {
  if (typeof source !== 'string') return source;
  for (const token of molangTokens(source).reverse()) {
    if (token.kind !== 'number') continue;
    let value = token.text;
    if (/e/i.test(value)) {
      const [mantissa, exponent] = value.toLowerCase().split('e');
      const [whole, fraction = ''] = mantissa.split('.');
      const digits = whole + fraction;
      const point = whole.length + Number(exponent);
      value =
        Math.abs(Number(exponent)) > 324
          ? `(${mantissa.startsWith('.') ? '0' + mantissa : mantissa}*math.pow(10,${exponent}))`
          : point <= 0
            ? '0.' + '0'.repeat(-point) + digits
            : point >= digits.length
              ? digits + '0'.repeat(point - digits.length)
              : digits.slice(0, point) + '.' + digits.slice(point);
    }
    if (value.startsWith('.')) value = '0' + value;
    if (value.endsWith('.')) value = value.slice(0, -1);
    source = source.slice(0, token.start) + value + source.slice(token.end);
  }
  return source;
}

export function blockbenchMolangSource(value) {
  if (typeof value !== 'string') return value;
  // BB 5 upgrades legacy axes through invertMolang. Its implicit-return path
  // mistakes <=/>= for assignments and leaves the expression's sign unchanged.
  // Explicit returns use its correct return-value conversion instead.
  let source = portableMolangSource(value);
  if (!source.includes(';') && !/\breturn\b/i.test(source)) return `return (${source});`;
  try {
    const parser = new Molang({}, { useOptimizer: false, useCache: false, keepGroups: true });
    const ast = parser.parse(source),
      pending = [ast];
    while (pending.length) {
      const node = pending.pop();
      if (node.type === 'ReturnExpression') {
        const expression = node.allExpressions[0];
        // Group the whole result: BB's text-based inversion must not negate a
        // ternary condition such as query.anim_time <= 0.5 along with its values.
        node.toString = () => `return (${expression})`;
      } else pending.push(...node.allExpressions);
    }
    return portableMolangSource(ast.toString());
  } catch {
    return source.replace(/\breturn\s*(?=\()/gi, 'return ');
  }
}

export function bedrockMolangSource(value) {
  const source = portableMolangSource(value);
  if (typeof source !== 'string') return source;
  // Animation JSON also passes through BB's axis converter on import. Its
  // implicit-return detection confuses comparisons with assignments, just as
  // it does for legacy BBmodel files. Native Bedrock accepts explicit returns.
  if (/[<>=!]=/.test(source)) return blockbenchMolangSource(source);
  return source.replace(/\breturn\s*(?=\()/gi, 'return ');
}

export function geckoMolangSource(value) {
  if (typeof value !== 'string') return value;
  // Gecko 4.9.2 has different operator precedence and loses nested ternaries
  // without explicit grouping. Serialize the parsed tree, never change the
  // editor's expression or trust precedence shared with a different runtime.
  const parser = new Molang({}, { useOptimizer: false, useCache: false, keepGroups: true });
  const ast = parser.parse(portableMolangSource(value));
  const write = (node) => {
    if (node.type === 'VoidExpression') return '0';
    // allExpressions prunes statically unreachable ternary branches, so its
    // indices are unsuitable for serialization (a false branch becomes #1).
    const children =
      node.type === 'TernaryExpression'
        ? [node.leftExpression, node.thenExpression, node.elseExpression]
        : node.allExpressions;
    if (node.type === 'GenericOperatorExpression') {
      if (node.operator === '=') return `${write(children[0])}=(${write(children[1])})`;
      return `(${write(children[0])}${node.operator}${write(children[1])})`;
    }
    if (node.type === 'TernaryExpression')
      return `((${write(children[0])})?(${write(children[1])}):(${children[2] ? write(children[2]) : '0'}))`;
    if (node.type === 'StatementExpression') return children.map((child) => write(child) + ';').join('');
    if (node.type === 'ReturnExpression') return `return (${write(children[0])})`;
    if (node.type === 'GroupExpression') {
      if (node.toString().startsWith('{')) throw Error('ui.animation-gecko-expression-unsupported');
      return write(children[0]);
    }
    if (node.type === 'FunctionExpression') return `${write(children[0])}(${children.slice(1).map(write).join(',')})`;
    if (node.type === 'PrefixExpression') return `(${node.toString().trim()[0]}(${write(children[0])}))`;
    return node.toString();
  };
  return portableMolangSource(write(ast));
}
