import { molangTokens } from '../../common/molang/syntax.js';
import { molangName } from '../../common/molang/ast.js';
import { molangVariableField } from '../../common/molang/variables.js';
import { animationExpressionFields } from './expression-fields.js';

const numericKey = (text) => String(Number(text));
const shortName = (name) => name.replace(/^variable\./, 'v.').replace(/^temp\./, 't.');
const longNumber = (token, digits) =>
  token.kind === 'number' && Number.isFinite(Number(token.text)) && token.text.replace(/[^0-9]/g, '').length > digits;
const rewrite = (source, replacement) => {
  for (const token of molangTokens(source).reverse()) {
    const text = replacement(token);
    if (text !== undefined) source = source.slice(0, token.start) + text + source.slice(token.end);
  }
  return source;
};

// Plan first, mutate once in the caller's undo transaction. Count only active
// sources; cached shared/XYZ formulas and native backups are rewritten too,
// but must not make a number look common when it only occurs once.
export function extractAnimationConstants(animations, variables = [], digits = 5) {
  digits = Number.isFinite(digits) ? Math.max(0, Math.trunc(digits)) : 5;
  const clips = structuredClone(animations),
    rows = structuredClone(variables);
  const fields = [
    ...animationExpressionFields(clips, { materialize: true }),
    ...rows.filter((row) => typeof row.value === 'string').map((row) => ({ owner: row, key: 'value', active: true }))
  ];
  const counts = new Map(),
    names = new Set(rows.map((row) => molangVariableField(row.field).name).filter(Boolean));
  for (const { owner, key, active } of fields)
    for (const token of molangTokens(owner[key])) {
      if (['variable', 'query', 'temp', 'context'].includes(token.kind)) names.add(molangName(token.text));
      if (active && longNumber(token, digits)) {
        const value = numericKey(token.text);
        counts.set(value, (counts.get(value) || 0) + 1);
      }
    }
  const replacements = new Map(),
    added = [],
    labels = new Set(rows.map((row) => row.name));
  const existing = new Map(
    rows
      .filter((row) => row.exportConstant && Number.isFinite(row.value))
      .map((row) => [String(row.value), molangVariableField(row.field).name])
      .filter(([, name]) => name && /^(variable|temp)\./.test(name))
  );
  let serial = 1;
  for (const [value, count] of counts) {
    if (count < 2) continue;
    if (existing.has(value)) {
      replacements.set(value, shortName(existing.get(value)));
      continue;
    }
    if (rows.length + added.length >= 256) continue;
    let field;
    do {
      field = `v.num_${serial++}`;
    } while (names.has(molangName(field)) || labels.has(field.slice(2)));
    names.add(molangName(field));
    replacements.set(value, field);
    added.push({
      uid: crypto.randomUUID(),
      field,
      name: field.slice(2),
      description: '',
      value: Number(value),
      exportConstant: true
    });
  }
  if (!replacements.size) return null;
  const used = new Set();
  for (const field of fields) {
    const source = field.owner[field.key];
    const referenced = new Set();
    const next = rewrite(source, (token) => {
      const name = longNumber(token, digits) ? replacements.get(numericKey(token.text)) : undefined;
      if (name) referenced.add(name);
      return name;
    });
    if (next === source || next.length > 16384) continue;
    referenced.forEach((name) => used.add(name));
    field.owner[field.key] = next;
    if (field.curve) field.curve.generated = false;
  }
  return used.size
    ? { animations: clips, variables: [...rows, ...added.filter((row) => used.has(row.field))], count: used.size }
    : null;
}

// Extracted numbers are project-owned constants, unlike external test values.
// Write them back into native assets so JSON/BBmodel never needs CB's variable
// panel to evaluate correctly. Ordinary external variables remain untouched.
export function inlineAnimationConstants(animations, variables = []) {
  const constants = new Map(
    variables
      .filter((row) => row.exportConstant && Number.isFinite(row.value))
      .map((row) => [molangVariableField(row.field).name, row.value])
      .filter(([name]) => name && /^(variable|temp)\./.test(name))
  );
  if (!constants.size) return animations;
  const clips = structuredClone(animations);
  for (const { owner, key } of animationExpressionFields(clips))
    owner[key] = rewrite(owner[key], (token) => {
      if (!['variable', 'temp'].includes(token.kind)) return undefined;
      const value = constants.get(molangName(token.text));
      if (value === undefined) return undefined;
      const [mantissa, exponent] = String(value).split('e');
      return exponent === undefined ? `(${mantissa})` : `(${mantissa}*math.pow(10,${Number(exponent)}))`;
    });
  return clips;
}
