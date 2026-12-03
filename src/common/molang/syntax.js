// Presentation helpers only: tokenizing/completion never evaluates user code.
const TOKEN =
  /\s+|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|'(?:[^'\\]|\\.)*(?:'|$)|(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?|[a-z_][\w.]*|\?\?|&&|\|\||[=!<>]=|./giy;
const KEYWORDS = new Set(['return', 'loop', 'for_each', 'break', 'continue', 'this', 'true', 'false']);

function identifierKind(text) {
  if (KEYWORDS.has(text)) return 'keyword';
  if (/^(query|q)\./.test(text)) return 'query';
  if (/^(variable|v)\./.test(text)) return 'variable';
  if (/^(temp|t)\./.test(text)) return 'temp';
  if (/^(context|c)\./.test(text)) return 'context';
  if (/^array\./.test(text)) return 'array';
  return /^math\./.test(text) ? 'function' : 'name';
}

export function molangTokens(source) {
  const tokens = [];
  TOKEN.lastIndex = 0;
  let match;
  while ((match = TOKEN.exec(source))) {
    const text = match[0],
      lower = text.toLowerCase();
    const kind = /^\s/.test(text)
      ? 'space'
      : /^\//.test(text) && text.length > 1
        ? 'comment'
        : text[0] === "'"
          ? 'string'
          : /^(\d|\.\d)/.test(text)
            ? 'number'
            : /^[a-z_]/i.test(text)
              ? identifierKind(lower)
              : /^[()[\]{},;]$/.test(text)
                ? 'punctuation'
                : 'operator';
    tokens.push({ text, kind, start: match.index, end: TOKEN.lastIndex });
  }
  return tokens;
}

const QUERIES = ['anim_time', 'life_time', 'delta_time', 'key_frame_lerp_time'];
const FUNCTIONS = [
  'abs',
  'acos',
  'asin',
  'atan',
  'atan2',
  'ceil',
  'clamp',
  'cos',
  'die_roll',
  'die_roll_integer',
  'exp',
  'floor',
  'hermite_blend',
  'lerp',
  'lerp_rotate',
  'ln',
  'max',
  'min',
  'min_angle',
  'mod',
  'pi',
  'pow',
  'random',
  'random_integer',
  'round',
  'sin',
  'sqrt',
  'trunc'
];
const CONSTANTS = new Set(['math.pi']);

export function molangNames(sources) {
  const names = new Set();
  for (const source of sources)
    for (const token of molangTokens(source)) {
      if (['variable', 'temp', 'context', 'array'].includes(token.kind) && !token.text.endsWith('.'))
        names.add(token.text);
    }
  return [...names];
}

export function molangCompletions(source, cursor, names = [], force = false) {
  const prefix = source.slice(0, cursor).match(/[a-z_][\w.]*$/i)?.[0] || '';
  if (!prefix && !force) return [];
  const start = cursor - prefix.length;
  const context = molangTokens(source).find((token) => token.start <= start && token.end > start);
  if (context && ['string', 'comment', 'number'].includes(context.kind)) return [];
  const end = cursor + (source.slice(cursor).match(/^[\w.]*/)?.[0].length || 0);
  const queryPrefix = /^q\./i.test(prefix) ? 'q.' : 'query.';
  const candidates = [
    ...['math.', 'query.', 'variable.', 'temp.', 'context.', 'array.'].map((label) => ({
      label,
      kind: 'name',
      insert: label
    })),
    ...QUERIES.map((name) => ({ label: queryPrefix + name, kind: 'query' })),
    ...['all', 'any', 'count', 'in_range'].map((name) => ({
      label: queryPrefix + name,
      kind: 'query',
      callable: true
    })),
    ...FUNCTIONS.map((name) => ({ label: `math.${name}`, kind: 'function' })),
    ...['return', 'loop', 'for_each', 'break', 'continue', 'this', 'true', 'false'].map((label) => ({
      label,
      kind: 'keyword'
    })),
    ...molangNames([source])
      .concat(names)
      .map((label) => ({ label, kind: identifierKind(label.toLowerCase()) }))
  ];
  const seen = new Set(),
    lower = prefix.toLowerCase();
  return candidates
    .filter((entry) => {
      const label = entry.label.toLowerCase();
      if (seen.has(label) || label === lower) return false;
      seen.add(label);
      return label.startsWith(lower) || (!lower.includes('.') && label.split('.').at(-1).startsWith(lower));
    })
    .slice(0, 12)
    .map((entry) => {
      const callable =
        entry.callable ||
        (entry.kind === 'function' && !CONSTANTS.has(entry.label)) ||
        ['loop', 'for_each'].includes(entry.label);
      const parentheses = callable && source.slice(end).trimStart()[0] !== '(';
      const insert = entry.insert || entry.label + (parentheses ? '()' : entry.label === 'return' ? ' ' : '');
      return { ...entry, start, end, insert, caret: insert.length - (parentheses ? 1 : 0) };
    });
}
