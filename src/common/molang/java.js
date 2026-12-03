import { Molang } from '../../vendor/molang/molang.js';
import { molangName } from './ast.js';

const quote = (value) => JSON.stringify(value).replaceAll('\u2028', '\\u2028').replaceAll('\u2029', '\\u2029');
export const javaNumber = (value) => {
  if (!Number.isFinite(value)) throw Error('Cannot export a non-finite Java animation value');
  const source = String(Number(value));
  return source.includes('e') || source.includes('.') ? source : `${source}.0`;
};

// Compile the parsed expression tree to Java source. No source replacement or
// Molang interpreter is required by the generated class at runtime.
export function createMolangJavaCompiler({ functionCall = () => null } = {}) {
  const methods = [],
    programs = new Map();
  let serial = 0;
  function compile(source) {
    if (typeof source === 'number' || Number.isFinite(Number(source))) return () => javaNumber(Number(source));
    if (programs.has(source)) return programs.get(source);
    const parser = new Molang({}, { useOptimizer: false, useCache: false, keepGroups: true });
    const ast = parser.parse(source);
    if (!parser.getParser().match('EOF', false)) throw Error('Unexpected trailing Molang input');
    let count = 0,
      writes = false;
    const helper = (body) => {
      const name = `expression${serial++}`;
      methods.push(`    private static double ${name}(Context c, double u, double self) {\n${body}\n    }`);
      return `${name}(c, u, self)`;
    };
    function expr(node, depth = 0) {
      if (++count > 4096 || depth > 128) throw Error('Molang expression structure limit exceeded');
      const children = node.allExpressions,
        read = (child) => expr(child, depth + 1);
      switch (node.type) {
        case 'NumberExpression':
        case 'StaticExpression':
          return javaNumber(Number(node.value));
        case 'BooleanExpression':
          return node.value ? '1.0' : '0.0';
        case 'StringExpression':
          return quote(node.eval());
        case 'VoidExpression':
          return '0.0';
        case 'NameExpression': {
          const name = molangName(node.name);
          if (name !== 'this' && !/^(query|variable|temp|context|math|array)\.[a-z0-9_.]+$/.test(name))
            throw Error(`Unsupported Molang name: ${name}`);
          return name === 'math.pi' ? 'Math.PI' : `c.read(${quote(name)}, u, self)`;
        }
        case 'GroupExpression':
          return `(${read(children[0])})`;
        case 'PrefixExpression': {
          const value = read(children[0]);
          if (node.tokenType === 'BANG') return `(truth(${value}) ? 0.0 : 1.0)`;
          if (node.tokenType === 'MINUS') return `(-(${value}))`;
          if (node.tokenType === 'PLUS') return `(+(${value}))`;
          throw Error(`Unsupported Molang prefix: ${node.tokenType}`);
        }
        case 'GenericOperatorExpression': {
          const [a, b] = children,
            op = node.operator;
          if (op === '=') {
            writes = true;
            if (a.type === 'ArrayAccessExpression') return array(a, read(b));
            const name = molangName(a.name);
            if (!/^(variable|temp)\./.test(name)) throw Error('Molang query/context values are read-only');
            return `c.write(${quote(name)}, ${read(b)})`;
          }
          if (op === '??') {
            let target = a;
            while (target.type === 'GroupExpression') target = target.allExpressions[0];
            return target.type === 'NameExpression'
              ? `(c.has(${quote(molangName(target.name))}) ? ${read(a)} : ${read(b)})`
              : read(a);
          }
          const left = read(a),
            right = read(b);
          if (op === '&&' || op === '||') return `((truth(${left}) ${op} truth(${right})) ? 1.0 : 0.0)`;
          if (['==', '!=', '<', '>', '<=', '>='].includes(op)) return `((${left}) ${op} (${right}) ? 1.0 : 0.0)`;
          if (['+', '-', '*', '/', '%'].includes(op)) return `((${left}) ${op} (${right}))`;
          throw Error(`Unsupported Molang operator: ${op}`);
        }
        case 'TernaryExpression':
          return `(truth(${read(children[0])}) ? ${read(children[1])} : ${children[2] ? read(children[2]) : '0.0'})`;
        case 'FunctionExpression': {
          const name = molangName(children[0].name),
            args = children.slice(1).map(read);
          return (
            functionCall(name, args) ||
            (name.startsWith('math.')
              ? `math(${quote(name.slice(5))}, new double[]{${args.join(', ')}})`
              : `c.environment.call(${quote(name)}, new Object[]{${args.join(', ')}})`)
          );
        }
        case 'ArrayAccessExpression':
          return array(node);
        case 'ReturnExpression':
          return `c.signal(1, ${read(children[0])})`;
        case 'BreakExpression':
          return 'c.signal(2, 0.0)';
        case 'ContinueExpression':
          return 'c.signal(3, 0.0)';
        case 'StatementExpression':
          return helper(
            children.map((child) => `        discard(${read(child)}); if (c.flow != 0) return c.result;`).join('\n') +
              '\n        return 0.0;'
          );
        case 'LoopExpression':
          return helper(`        int count = (int)(${read(children[0])});
        for (int i = 0; i < count; i++) {
            c.tick(); discard(${read(children[1])});
            if (c.flow == 1) return c.result;
            if (c.flow == 2) { c.flow = 0; break; }
            c.flow = 0;
        }
        return 0.0;`);
        default:
          throw Error(`Molang Java export does not support ${node.type}`);
      }
      function array(target, value) {
        const [name, index] = target.allExpressions;
        if (name.type !== 'NameExpression') throw Error('Java export requires named Molang arrays');
        const key = molangName(name.name);
        if (value !== undefined && !/^(variable|temp)\./.test(key))
          throw Error('Molang query/context arrays are read-only');
        return `c.array(${quote(key)}, ${read(index)}${value === undefined ? '' : `, ${value}`})`;
      }
    }
    const value = expr(ast);
    const result = helper(`        c.flow = 0; c.operations = 0; c.temporaries.clear();
${writes ? '        java.util.Map<String, Double> previous = new java.util.HashMap<>(c.variables);' : ''}
        try { double value = ${value}; if (Double.isFinite(value)) return value; }
        catch (RuntimeException error) { /* Match editor fallback for failed expressions. */ }
${writes ? '        c.variables.clear(); c.variables.putAll(previous);' : ''}
        return self;`);
    const call = (u = 'u', self = 'self') => result.replace('(c, u, self)', `(c, ${u}, ${self})`);
    programs.set(source, call);
    return call;
  }
  return { compile, source: () => methods.join('\n\n') };
}
