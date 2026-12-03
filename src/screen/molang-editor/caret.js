// A non-interactive text mirror follows the native control's font, wrapping,
// tabs and scroll offsets. No text is inserted into the editable document.
export function createTextCaretLocator(doc) {
  let mirror = null;
  return (input) => {
    if (!mirror) {
      mirror = doc.createElement('div');
      mirror.setAttribute('aria-hidden', 'true');
      mirror.setAttribute('translate', 'no');
      mirror.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;z-index:-1;';
      doc.body.append(mirror);
    }
    const style = doc.defaultView.getComputedStyle(input),
      bounds = input.getBoundingClientRect();
    for (const name of [
      'boxSizing',
      'fontFamily',
      'fontSize',
      'fontWeight',
      'fontStyle',
      'fontStretch',
      'lineHeight',
      'letterSpacing',
      'wordSpacing',
      'textTransform',
      'textIndent',
      'tabSize',
      'direction',
      'paddingTop',
      'paddingRight',
      'paddingBottom',
      'paddingLeft',
      'borderTopWidth',
      'borderRightWidth',
      'borderBottomWidth',
      'borderLeftWidth',
      'wordBreak',
      'overflowWrap'
    ])
      mirror.style[name] = style[name];
    mirror.style.borderStyle = 'solid';
    mirror.style.whiteSpace = input.tagName === 'INPUT' ? 'pre' : style.whiteSpace;
    // clientWidth excludes a textarea's scrollbar, while the border box does not.
    mirror.style.width = `${input.clientWidth + parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth)}px`;
    const cursor = input.selectionStart ?? input.value.length,
      marker = doc.createElement('span');
    marker.textContent = input.value.slice(cursor) || '\u200b';
    mirror.replaceChildren(doc.createTextNode(input.value.slice(0, cursor)), marker);
    const at = marker.getClientRects()[0] || marker.getBoundingClientRect(),
      base = mirror.getBoundingClientRect();
    const height = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.2;
    return {
      x: Math.max(bounds.left, Math.min(bounds.right, bounds.left + at.left - base.left - input.scrollLeft)),
      y: Math.max(bounds.top, Math.min(bounds.bottom - height, bounds.top + at.top - base.top - input.scrollTop)),
      height
    };
  };
}
