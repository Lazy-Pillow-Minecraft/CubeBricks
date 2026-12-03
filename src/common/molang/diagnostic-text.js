const EXACT = new Map([
  ['Missing Molang operand', 'ui.molang-error-missing-operand'],
  ['Unsupported Molang name', 'ui.molang-error-invalid-name'],
  ['Unexpected trailing Molang input', 'ui.molang-error-trailing-input'],
  ['Molang source length limit exceeded', 'ui.molang-error-source-limit'],
  ['Molang expression structure limit exceeded', 'ui.molang-error-structure-limit'],
  ['Molang execution limit exceeded', 'ui.molang-error-execution-limit'],
  ['Molang roll limit exceeded', 'ui.molang-error-roll-limit'],
  ['Molang query/context values are read-only', 'ui.molang-error-readonly-value'],
  ['Molang query/context arrays are read-only', 'ui.molang-error-readonly-array'],
  ['Non-finite or non-numeric result', 'ui.molang-error-invalid-result'],
  ['Reentrant Molang evaluation is not supported', 'ui.molang-error-reentrant'],
  ['Operator not implemented', 'ui.molang-error-unsupported-operator'],
  ['Missing semicolon after function expression', 'ui.molang-error-missing-semicolon'],
  ['! was used as a binary operator', 'ui.molang-error-binary-not'],
  ['"&" not followed by another "&"', 'ui.molang-error-double-and'],
  ['"|" not followed by another "|"', 'ui.molang-error-double-or']
]);
const SYMBOLS = {
  LEFT_PARENT: '(',
  RIGHT_PARENT: ')',
  CURLY_LEFT: '{',
  CURLY_RIGHT: '}',
  ARRAY_LEFT: '[',
  ARRAY_RIGHT: ']',
  COMMA: ',',
  SEMICOLON: ';',
  PLUS: '+',
  MINUS: '-',
  ASTERISK: '*',
  SLASH: '/',
  EQUALS: '=',
  ASSIGN: '=',
  BANG: '!',
  GREATER: '>',
  SMALLER: '<',
  QUESTION: '?',
  COLON: ':',
  AND: '&',
  OR: '|',
  LOOP: 'loop',
  FOR_EACH: 'for_each',
  RETURN: 'return',
  BREAK: 'break',
  CONTINUE: 'continue',
  TRUE: 'true',
  FALSE: 'false'
};
const TYPES = {
  number: 'number',
  NumericExpression: 'number',
  boolean: 'boolean',
  BooleanExpression: 'boolean',
  string: 'string',
  StringExpression: 'string',
  undefined: 'undefined',
  object: 'object',
  NameExpression: 'name',
  EOF: 'end',
  NAME: 'name',
  NUMBER: 'number',
  STRING: 'string',
  GenericOperatorExpression: 'expression',
  GroupExpression: 'expression',
  FunctionExpression: 'function',
  VoidExpression: 'undefined'
};

function typeName(value, t) {
  const type = TYPES[value];
  return type ? t(`ui.molang-type-${type}`) : value;
}
function tokenName(value, t) {
  return SYMBOLS[value] || typeName(value, t);
}

// Keep diagnostics and source language-neutral in storage/runtime. Only the
// presentation layer translates explanations; names and source stay verbatim.
export function molangDiagnosticText(issue, t) {
  const detail = String(issue.detail || '');
  if (issue.code === 'unavailable') {
    const kind = detail.startsWith('query.')
      ? 'query'
      : detail.startsWith('context.')
        ? 'context'
        : detail.startsWith('math.')
          ? 'function'
          : detail.startsWith('array.')
            ? 'array'
            : 'data';
    return t(`ui.molang-error-missing-${kind}`, [detail]);
  }
  if (EXACT.has(detail)) return t(EXACT.get(detail));
  let match;
  if ((match = detail.match(/^Expected token "([^"]+)" and found "([^"]+)"$/)))
    return t('ui.molang-error-expected-token', [tokenName(match[1], t), tokenName(match[2], t)]);
  if ((match = detail.match(/^Cannot parse (\S+) expression/)))
    return t('ui.molang-error-unexpected-token', [tokenName(match[1], t)]);
  if ((match = detail.match(/^Unknown (?:prefix operator|infix parselet): "([^"]+)"$/)))
    return t('ui.molang-error-unknown-operator', [tokenName(match[1], t)]);
  if ((match = detail.match(/^(loop|for_each|function)\(\) called without arguments$/)))
    return t('ui.molang-error-no-arguments', [match[1]]);
  if ((match = detail.match(/^There must be exactly (two|three) (loop|for_each)\(\) arguments; found (\d+)$/)))
    return t('ui.molang-error-argument-count', [match[2], match[1] === 'two' ? 2 : 3, match[3]]);
  if ((match = detail.match(/^Cannot loop more than 1024x times, received "(.*?)"$/)))
    return t('ui.molang-error-loop-limit', [match[1]]);
  if ((match = detail.match(/^First loop\(\) argument must be of type number, received "(.*?)"$/)))
    return t('ui.molang-error-argument-type', ['loop', 1, typeName('number', t), typeName(match[1], t)]);
  if ((match = detail.match(/^(First|Second) for_each\(\) argument must be (a variable|an array), received "(.*?)"$/)))
    return t('ui.molang-error-argument-type', [
      'for_each',
      match[1] === 'First' ? 1 : 2,
      t(match[2] === 'a variable' ? 'ui.molang-type-name' : 'ui.molang-type-array'),
      typeName(match[3], t)
    ]);
  if ((match = detail.match(/^(.*?) is not callable!$/)))
    return t('ui.molang-error-not-callable', [typeName(match[1], t)]);
  if ((match = detail.match(/^"(.*?)" is not an array$/)))
    return t('ui.molang-error-not-array', [typeName(match[1], t)]);
  if (detail.startsWith('No closing bracket for opening bracket')) return t('ui.molang-error-missing-bracket');
  if ((match = detail.match(/^Cannot assign to (.*)$/)))
    return t('ui.molang-error-invalid-assignment', [typeName(match[1], t)]);
  if ((match = detail.match(/^Cannot use numeric operators for expression "([\s\S]*)"$/)))
    return t('ui.molang-error-numeric-operands', [match[1]]);
  if ((match = detail.match(/^Cannot use "(.*?)" operator in front of (\S+) "([\s\S]*)"$/)))
    return t('ui.molang-error-prefix-type', [tokenName(match[1], t), typeName(match[2], t), match[3]]);
  if (detail.startsWith('Cannot use context switch operator')) return t('ui.molang-error-context-switch');
  return t(issue.code === 'syntax' ? 'ui.molang-error-syntax' : 'ui.molang-error-evaluation', [detail]);
}

export function formatMolangDiagnostic(issue, t) {
  const message = molangDiagnosticText(issue, t);
  return issue.source ? `${message}\n${issue.source}` : message;
}
