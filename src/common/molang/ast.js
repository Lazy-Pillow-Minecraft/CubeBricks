import { expressions } from '../../vendor/molang/molang.js';

export const molangName = (name) =>
  String(name)
    .toLowerCase()
    .replace(/^[qvtc]\./, (prefix) => ({ 'q.': 'query.', 'v.': 'variable.', 't.': 'temp.', 'c.': 'context.' })[prefix]);
const allowed = /^(?:query|variable|temp|context|math|array)\.[a-z0-9_.]+$/;

// Parse once, then guard AST execution rather than compiling JavaScript. A
// single shared budget also bounds nested loops and host roll functions.
export function guardMolangAst(ast, charge, missing, beforeWrite = () => {}, beforeArrayWrite = beforeWrite) {
  const pending = [[ast, 0]],
    seen = new Set();
  while (pending.length) {
    const [node, depth] = pending.pop();
    if (seen.has(node)) continue;
    seen.add(node);
    if (depth > 128 || seen.size > 4096) throw Error('Molang expression structure limit exceeded');
    if (
      node.type === 'GenericOperatorExpression' &&
      node.allExpressions.some((child) => child.type === 'VoidExpression')
    )
      throw Error('Missing Molang operand');
    if (node.type === 'GenericOperatorExpression' && node.operator === '??') {
      let left = node.allExpressions[0];
      while (left.type === 'GroupExpression' && left.allExpressions.length === 1) left = left.allExpressions[0];
      left.molangNullable = true;
    }
    if (node instanceof expressions.NameExpression) {
      const name = molangName(node.toString());
      if (
        name !== 'this' &&
        (!allowed.test(name) ||
          name.split('.').some((part) => ['__proto__', 'prototype', 'constructor'].includes(part)))
      )
        throw Error('Unsupported Molang name');
      if (!/^(variable|temp)\./.test(name))
        node.setPointer = () => {
          throw Error('Molang query/context values are read-only');
        };
      else {
        const write = node.setPointer.bind(node);
        node.setPointer = (value) => {
          beforeWrite(name);
          return write(value);
        };
      }
    }
    if (node.type === 'GenericOperatorExpression' && node.operator === '=') ast.molangWrites = true;
    if (node.type === 'ForEachExpression') ast.molangWrites = true;
    if (node.type === 'ArrayAccessExpression') {
      const [arrayExpression, indexExpression] = node.allExpressions;
      const indexOf = (array) => Math.max(0, Math.trunc(Number(indexExpression.eval())) || 0) % array.length;
      // Molang truncates indices, clamps negative values, and wraps at length.
      node.eval = () => {
        const array = arrayExpression.eval();
        return Array.isArray(array) && array.length ? array[indexOf(array)] : undefined;
      };
      let target = node.allExpressions[0];
      while (target.type === 'ArrayAccessExpression') target = target.allExpressions[0];
      if (!(target instanceof expressions.NameExpression) || !/^(variable|temp)\./.test(molangName(target.toString())))
        node.setPointer = () => {
          throw Error('Molang query/context arrays are read-only');
        };
      else
        node.setPointer = (value) => {
          const array = arrayExpression.eval();
          if (Array.isArray(array) && array.length) {
            const index = indexOf(array);
            beforeArrayWrite(molangName(target.toString()), array, index);
            array[index] = value;
          }
        };
    }
    const evaluate = node.eval.bind(node);
    node.eval = () => {
      charge(1);
      const value = evaluate();
      if (value == null && !node.molangNullable) {
        if (node instanceof expressions.NameExpression) {
          missing(molangName(node.toString()));
          return 0;
        }
        if (node.type === 'ArrayAccessExpression') return 0;
      }
      return value;
    };
    for (const child of node.allExpressions) pending.push([child, depth + 1]);
  }
  return ast;
}
