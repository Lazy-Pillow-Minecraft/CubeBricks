const INDENT = '  ';

// Return a text replacement and caret range; the DOM adapter emits the normal
// input event, keeping indentation in the same edit/undo path as ordinary text.
export function molangIndentEdit(source, start, end, key, outdent = false) {
  const lineStart = start ? source.lastIndexOf('\n', start - 1) + 1 : 0;
  const indent = source.slice(lineStart).match(/^[\t ]*/)[0];
  if (key === 'Enter') {
    const before = source.slice(lineStart, start).trimEnd();
    const after = source.slice(end).trimStart();
    const inside = before.endsWith('{');
    const first = '\n' + indent + (inside ? INDENT : '');
    const text = first + (inside && after.startsWith('}') ? '\n' + indent : '');
    return { start, end, text, selectionStart: start + first.length, selectionEnd: start + first.length };
  }
  if (start === end && !outdent)
    return {
      start,
      end,
      text: INDENT,
      selectionStart: start + INDENT.length,
      selectionEnd: start + INDENT.length
    };
  const lastLine = end > start && source[end - 1] === '\n' ? end - 1 : end;
  const replaceEnd = source.indexOf('\n', lastLine);
  const limit = replaceEnd < 0 ? source.length : replaceEnd;
  const lines = source.slice(lineStart, limit).split('\n');
  let firstDelta = 0,
    totalDelta = 0;
  const text = lines
    .map((line, index) => {
      const removed = outdent ? line.match(/^(?: {1,2}|\t)/)?.[0].length || 0 : 0;
      const delta = outdent ? -removed : INDENT.length;
      if (!index) firstDelta = delta;
      totalDelta += delta;
      return outdent ? line.slice(removed) : INDENT + line;
    })
    .join('\n');
  return {
    start: lineStart,
    end: limit,
    text,
    selectionStart: Math.max(lineStart, start + firstDelta),
    selectionEnd: Math.max(lineStart, end + (start === end ? firstDelta : totalDelta))
  };
}
