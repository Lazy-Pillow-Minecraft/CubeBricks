import { Molang } from '../../vendor/molang/molang.js';
import { molangTokens } from '../../common/molang/syntax.js';

const parser = () => new Molang({}, { useOptimizer: false, useCache: false, keepGroups: true });
const simple = (value) => typeof value === 'number' || !/[;]|\breturn\b/i.test(value);

// Combine programs by their returned values, preserving side effects and early
// returns without enclosing statement blocks in arithmetic parentheses.
export function valueProgram(value, target, done) {
  if (simple(value)) return `${target}=(${value});`;
  const ast = parser().parse(value);
  function lower(node) {
    const children = [...node.allExpressions];
    children.forEach(lower);
    if (node.type === 'ReturnExpression') {
      node.toString = () => `{${target}=(${children[0]});${done}=1;}`;
    } else if (node.type === 'StatementExpression') {
      node.toString = () => children.map((child) => `!${done}?{${child};};`).join('');
    }
  }
  lower(ast);
  return `${target}=0;${done}=0;${ast.toString().replace(/;+\s*$/, '')};`;
}

export function replaceLerpTime(value, u) {
  if (typeof value !== 'string' || !value.toLowerCase().includes('key_frame_lerp_time')) return value;
  const matches = molangTokens(value).filter((token) => /^(?:query|q)\.key_frame_lerp_time$/i.test(token.text));
  for (const token of matches.reverse()) value = value.slice(0, token.start) + `(${u})` + value.slice(token.end);
  return value;
}

export function combinedValue(values, formula) {
  const allSources = values.join(' ').toLowerCase().replace(/\bt\./g, 'temp.');
  let prefix = 'temp.cb_curve_';
  while (allSources.includes(prefix)) prefix += 'x';
  const variables = values.map((_, index) => `${prefix}${index}`);
  return (
    values.map((value, index) => valueProgram(value, variables[index], `${prefix}done${index}`)).join('') +
    `return ${formula(...variables)};`
  );
}
