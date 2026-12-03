import { molangName } from './ast.js';
import { molangTokens } from './syntax.js';

// Resolve referenced rows before their consumers, independently of list order.
// Self-references may read the previous value; mutual cycles fall back to zero.
export function createMolangBindingPlan(bindings, runtime) {
  const byName = new Map(bindings.map((binding) => [binding.name, binding]));
  const visited = new Set(),
    path = [],
    cyclic = new Set(),
    result = [];
  function visit(binding) {
    const index = path.indexOf(binding.name);
    if (index >= 0) {
      for (const name of path.slice(index)) cyclic.add(name);
      return;
    }
    if (visited.has(binding.name)) return;
    path.push(binding.name);
    if (typeof binding.source === 'string')
      for (const token of molangTokens(binding.source)) {
        if (!['variable', 'temp'].includes(token.kind)) continue;
        const name = molangName(token.text);
        if (name !== binding.name && byName.has(name)) visit(byName.get(name));
      }
    path.pop();
    visited.add(binding.name);
    result.push({ ...binding, program: typeof binding.source === 'string' ? runtime.compile(binding.source) : null });
  }
  for (const binding of bindings) visit(binding);
  return result.map((binding) => ({ ...binding, cyclic: cyclic.has(binding.name) }));
}

export function evaluateMolangBindings(plan, runtime, clip = null) {
  for (const binding of plan) {
    const location = { clip, field: binding.name };
    runtime.beforeWrite(binding.name);
    let value = 0;
    if (binding.cyclic) {
      runtime.source = binding.source;
      runtime.location = location;
      runtime.report('evaluation', 'Circular Molang variable dependency');
    } else value = runtime.evaluate(binding.source, { program: binding.program, fallback: 0, location });
    runtime.setValues(binding.name.split('.')[0], { [binding.name]: value });
  }
}
