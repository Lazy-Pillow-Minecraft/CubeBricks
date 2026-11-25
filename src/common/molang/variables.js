import { molangName } from './ast.js';

const PROTECTED_QUERIES = new Set(['anim_time', 'life_time', 'delta_time', 'key_frame_lerp_time', 'all', 'any', 'count', 'in_range']);

export function molangVariableField(field) {
  const source = String(field || '').trim();
  const name = molangName(source.includes('.') ? source : `variable.${source}`);
  if (!/^(query|variable|context)\.[a-z_][a-z0-9_]*(?:\.[a-z_][a-z0-9_]*)*$/.test(name)
    || name.split('.').some(part => ['__proto__', 'prototype', 'constructor'].includes(part)))
    return { error: 'ui.molang-variable-invalid-field' };
  if (name.startsWith('query.') && PROTECTED_QUERIES.has(name.slice(6)))
    return { error: 'ui.molang-variable-reserved-field' };
  return { name };
}

export function normalizeMolangVariables(value) {
  if (!Array.isArray(value)) return [];
  const used = new Set();
  return value.slice(0, 256).filter(row => row && typeof row === 'object').map(row => {
    let uid = typeof row.uid === 'string' && row.uid ? row.uid : crypto.randomUUID();
    if (used.has(uid)) uid = crypto.randomUUID();
    used.add(uid);
    return { uid, field: String(row.field || '').slice(0, 256), name: String(row.name || '').slice(0, 256),
      description: String(row.description || '').slice(0, 4096), value: Number.isFinite(Number(row.value)) ? Number(row.value) : 0 };
  });
}

export function molangVariableEnvironment(rows = []) {
  const queries = Object.create(null), variables = Object.create(null), context = Object.create(null);
  const names = [], errors = new Map(), seen = new Set();
  for (const row of rows) {
    const field = molangVariableField(row.field);
    if (field.error) { errors.set(row.uid, field.error); continue; }
    if (seen.has(field.name)) { errors.set(row.uid, 'ui.molang-variable-duplicate-field'); continue; }
    seen.add(field.name);
    const namespace = field.name.split('.')[0], key = field.name.slice(namespace.length + 1);
    const target = namespace === 'query' ? queries : namespace === 'context' ? context : variables;
    target[key] = Number.isFinite(row.value) ? row.value : 0;
    names.push(field.name, field.name.replace(/^(query|variable|context)\./, part => ({ 'query.': 'q.', 'variable.': 'v.', 'context.': 'c.' })[part]));
  }
  return { queries, variables, context, names, errors, signature: JSON.stringify([queries, variables, context]) };
}
