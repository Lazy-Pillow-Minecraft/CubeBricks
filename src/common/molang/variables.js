import { molangName } from './ast.js';

const PROTECTED_QUERIES = new Set([
  'anim_time',
  'life_time',
  'delta_time',
  'key_frame_lerp_time',
  'all',
  'any',
  'count',
  'in_range'
]);

export function molangVariableType(field) {
  return /^(query|context|temp)\./.exec(molangName(String(field || '').trim()))?.[1] || 'variable';
}

export function molangVariableValue(field, value) {
  if (
    ['variable', 'temp'].includes(molangVariableType(field)) &&
    typeof value === 'string' &&
    (!value.trim() || !Number.isFinite(Number(value)))
  )
    return value.slice(0, 16384);
  return Number.isFinite(Number(value)) ? Number(value) : 0;
}

export function defaultMolangVariableName(rows = []) {
  const names = new Set(rows.map((row) => row.name));
  let index = 1;
  while (names.has(`variable_${index}`)) index++;
  return `variable_${index}`;
}

export function molangVariableField(field) {
  const source = String(field || '').trim();
  const name = molangName(source.includes('.') ? source : `variable.${source}`);
  if (
    !/^(query|variable|context|temp)\.[a-z_][a-z0-9_]*(?:\.[a-z_][a-z0-9_]*)*$/.test(name) ||
    name.split('.').some((part) => ['__proto__', 'prototype', 'constructor'].includes(part))
  )
    return { error: 'ui.molang-variable-invalid-field' };
  if (name.startsWith('query.') && PROTECTED_QUERIES.has(name.slice(6)))
    return { error: 'ui.molang-variable-reserved-field' };
  return { name };
}

export function normalizeMolangVariables(value) {
  if (!Array.isArray(value)) return [];
  const used = new Set();
  return value
    .slice(0, 256)
    .filter((row) => row && typeof row === 'object')
    .map((row, index) => {
      let uid = typeof row.uid === 'string' && row.uid ? row.uid : crypto.randomUUID();
      if (used.has(uid)) uid = crypto.randomUUID();
      used.add(uid);
      const field = String(row.field || '').slice(0, 256);
      const name =
        String(row.name || '').trim() ||
        field.replace(/^(query|variable|context|temp|q|v|c|t)\./i, '') ||
        `variable_${index + 1}`;
      return {
        uid,
        field,
        name: name.slice(0, 256),
        description: String(row.description || '').slice(0, 4096),
        value: row.exportConstant
          ? Number.isFinite(Number(row.value))
            ? Number(row.value)
            : 0
          : molangVariableValue(field, row.value),
        ...(row.exportConstant ? { exportConstant: true } : {})
      };
    });
}

export function molangVariableEnvironment(rows = []) {
  const queries = Object.create(null),
    variables = Object.create(null),
    context = Object.create(null);
  const names = [],
    expressions = [],
    temporaries = [],
    errors = new Map(),
    seen = new Set();
  for (const row of rows) {
    const field = molangVariableField(row.field);
    if (field.error) {
      errors.set(row.uid, field.error);
      continue;
    }
    if (seen.has(field.name)) {
      errors.set(row.uid, 'ui.molang-variable-duplicate-field');
      continue;
    }
    seen.add(field.name);
    const namespace = field.name.split('.')[0],
      key = field.name.slice(namespace.length + 1);
    const value = molangVariableValue(field.name, row.value);
    if (namespace === 'temp') temporaries.push({ name: field.name, source: value });
    else if (namespace === 'variable' && typeof value === 'string' && value.trim())
      expressions.push({ name: field.name, source: value });
    const target = namespace === 'query' ? queries : namespace === 'context' ? context : variables;
    if (namespace !== 'temp') target[key] = Number.isFinite(value) ? value : 0;
    names.push(
      field.name,
      field.name.replace(
        /^(query|variable|context|temp)\./,
        (part) => ({ 'query.': 'q.', 'variable.': 'v.', 'context.': 'c.', 'temp.': 't.' })[part]
      )
    );
  }
  return {
    queries,
    variables,
    context,
    expressions,
    temporaries,
    names,
    errors,
    signature: JSON.stringify([queries, variables, context, expressions, temporaries])
  };
}
