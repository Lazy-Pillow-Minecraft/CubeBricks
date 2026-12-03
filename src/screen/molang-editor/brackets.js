const pairs = { '(': ['(', ')'], ')': ['(', ')'], '[': ['[', ']'], ']': ['[', ']'], '{': ['{', '}'], '}': ['{', '}'] };

// Keep the text selected inside the new pair, allowing repeated wrapping.
// Empty selections retain the normal text control's typing behavior.
export function molangBracketEdit(source, start, end, key) {
  const pair = pairs[key];
  if (!pair || start === end) return null;
  return {
    start,
    end,
    text: pair[0] + source.slice(start, end) + pair[1],
    selectionStart: start + 1,
    selectionEnd: end + 1
  };
}
