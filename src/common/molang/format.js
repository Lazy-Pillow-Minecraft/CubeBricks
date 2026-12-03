import { molangTokens } from './syntax.js';

// Format token spacing only. Strings/comments are opaque, and neither the
// parser nor its serializer is used, so user syntax is not rewritten as an AST.
export function formatMolang(source) {
  const tokens = molangTokens(source).filter((token) => token.kind !== 'space');
  let output = '',
    depth = 0,
    lineStart = true,
    previous = null;
  const newline = () => {
    output = output.trimEnd() + '\n';
    lineStart = true;
  };
  const write = (text) => {
    if (lineStart) {
      output += '  '.repeat(depth);
      lineStart = false;
    }
    output += text;
  };
  const longLine = () => output.length - output.lastIndexOf('\n') - 1 > 72;
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index],
      text = token.text,
      next = tokens[index + 1]?.text;
    if (text === '}') {
      depth = Math.max(0, depth - 1);
      if (!lineStart) newline();
      write('}');
      if (next && ![')', ']', ';', ',', '?', ':'].includes(next)) newline();
    } else if (text === '{') {
      if (!lineStart && previous?.text !== '(' && !/\s$/.test(output)) write(' ');
      write('{');
      depth++;
      newline();
    } else if (text === ';') {
      write(';');
      if (next) newline();
    } else if (text === ',') {
      write(',');
      if (longLine()) {
        newline();
        write('  ');
      } else write(' ');
    } else if (text === ')' || text === ']') {
      output = output.trimEnd();
      write(text);
    } else if (text === '(' || text === '[') write(text);
    else if (token.kind === 'comment') {
      if (!lineStart) write(' ');
      write(text);
      if (next) newline();
    } else {
      if (
        longLine() &&
        token.kind === 'operator' &&
        previous?.kind !== 'operator' &&
        ['+', '-', '*', '/', '??', '?', ':', '&&', '||'].includes(text)
      ) {
        newline();
        write('  ');
      }
      if (!lineStart && !/\s$/.test(output) && previous && !['(', '['].includes(previous.text)) write(' ');
      write(text);
    }
    previous = token;
  }
  return output.trimEnd();
}

export function inlineMolang(source) {
  return molangTokens(source)
    .map((token) => (token.kind === 'space' ? ' ' : token.text))
    .join('')
    .trim();
}
