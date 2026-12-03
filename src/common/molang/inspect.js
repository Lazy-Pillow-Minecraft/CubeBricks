import { expressions } from '../../vendor/molang/molang.js';
import { MolangRuntime } from './runtime.js';
import { molangName } from './ast.js';

const EMPTY = Object.freeze([]);

// Passive checks can run before a consumer selects or plays an asset. They
// compile syntax and inspect names, without executing assignments or queries.
export function createMolangInspector({ queries = {}, context = {} } = {}) {
  const runtime = new MolangRuntime({ queries, context });
  const cache = new Map();
  return (source) => {
    if (typeof source !== 'string' || !source.trim() || Number.isFinite(Number(source))) return EMPTY;
    if (cache.has(source)) return cache.get(source);
    const program = runtime.compile(source),
      issues = [];
    if (program.error) issues.push({ code: 'syntax', detail: program.error, source });
    else {
      const pending = [program.ast],
        seen = new Set(),
        unavailable = new Set();
      while (pending.length) {
        const node = pending.pop();
        if (!node || seen.has(node)) continue;
        seen.add(node);
        if (node instanceof expressions.NameExpression) {
          const name = molangName(node.toString());
          if (
            !node.molangNullable &&
            name !== 'this' &&
            !/^(variable|temp)\./.test(name) &&
            !Object.hasOwn(runtime.environment, name)
          )
            unavailable.add(name);
        }
        for (const child of node.allExpressions || []) pending.push(child);
      }
      for (const detail of unavailable) issues.push({ code: 'unavailable', detail, source });
    }
    if (cache.size >= 256) cache.delete(cache.keys().next().value);
    const result = Object.freeze(issues);
    cache.set(source, result);
    return result;
  };
}
