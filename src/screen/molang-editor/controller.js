import { molangCompletions, molangTokens } from '../../common/molang/syntax.js';
import { molangIndentEdit } from './indent.js';
import { molangBracketEdit } from './brackets.js';
import { createTextCaretLocator } from './caret.js';

// A transparent native text control owns selection, IME and clipboard behavior;
// its non-interactive mirror supplies syntax colors without rewriting the caret.
export function createMolangEditor({
  root,
  escapeHtml,
  names = () => [],
  locals = [],
  selector = '[data-molang-field]',
  popupId = 'molang-completions'
}) {
  const localNames = new Set(locals.map((name) => name.toLowerCase()));
  const sizes = new WeakMap();
  let popup = null,
    field = null,
    suggestions = [],
    selected = 0;
  const doc = root.ownerDocument,
    win = doc.defaultView;
  const locateCaret = createTextCaretLocator(doc);
  const optionId = popupId.replace(/s$/, '');
  function inlineScroll(input) {
    const editor = input.closest('.molang-editor');
    let track = editor.querySelector('[data-molang-scroll]');
    if (input.tagName !== 'INPUT' || input.type !== 'text') {
      if (track) track.hidden = true;
      return;
    }
    if (!track) {
      track = doc.createElement('div');
      track.className = 'molang-inline-scroll';
      track.dataset.molangScroll = '';
      track.setAttribute('aria-hidden', 'true');
      track.append(doc.createElement('i'));
      editor.append(track);
    }
    const range = input.scrollWidth - input.clientWidth;
    track.hidden = range <= 1;
    if (!track.hidden) {
      track.firstChild.style.width = `${track.clientWidth + range}px`;
      track.scrollLeft = input.scrollLeft;
    }
  }
  function refresh(input) {
    const editor = input.closest('.molang-editor');
    if (!editor) return;
    const numeric = input.type === 'number';
    editor.classList.toggle('is-number', numeric);
    const mirror = editor.querySelector('[data-molang-mirror]');
    const source = input.value;
    if (mirror.dataset.source !== source) {
      mirror.dataset.source = source;
      mirror.innerHTML =
        molangTokens(source)
          .map((token) =>
            token.kind === 'space'
              ? escapeHtml(token.text)
              : `<span class="molang-${token.kind === 'name' && localNames.has(token.text.toLowerCase()) ? 'local' : token.kind}">${escapeHtml(token.text)}</span>`
          )
          .join('') + '\n';
    }
    if (input.hasAttribute('data-molang-autosize')) {
      const style = win.getComputedStyle(input),
        sizeKey = `${source}:${input.clientWidth}:${style.font}:${style.lineHeight}:${style.padding}`;
      if (sizes.get(input) !== sizeKey) {
        sizes.set(input, sizeKey);
        input.style.height = '0px';
        input.style.height = `${Math.ceil(input.scrollHeight + parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth))}px`;
        input.scrollTop = input.scrollLeft = 0;
      }
    } else if (input.tagName === 'TEXTAREA' && !input.hasAttribute('data-molang-multiline')) {
      // Wrap long expressions while preserving the channel's one full-width row.
      input.style.height = '27px';
      input.style.height = `${Math.min(160, Math.max(27, input.scrollHeight + 2))}px`;
      mirror.style.paddingRight = `${5 + Math.max(0, input.offsetWidth - input.clientWidth - 2)}px`;
    }
    if (input.hasAttribute('data-molang-multiline'))
      mirror.style.paddingRight = `${5 + Math.max(0, input.offsetWidth - input.clientWidth - 2)}px`;
    mirror.scrollTop = input.scrollTop;
    mirror.scrollLeft = input.scrollLeft;
    inlineScroll(input);
    if (!numeric) input.setAttribute('aria-autocomplete', 'list');
    else input.removeAttribute('aria-autocomplete');
  }
  function hide() {
    if (popup) popup.hidden = true;
    if (field) {
      field.removeAttribute('aria-controls');
      field.removeAttribute('aria-activedescendant');
      field.removeAttribute('aria-expanded');
    }
    field = null;
    suggestions = [];
  }
  function renderSuggestions() {
    popup.innerHTML = suggestions
      .map(
        (entry, index) => `<button type="button" role="option" translate="no"
      id="${optionId}-${index}" data-molang-completion="${index}" aria-selected="${index === selected}"
      class="molang-${entry.kind}">${escapeHtml(entry.label)}${entry.insert.endsWith('()') ? '()' : ''}</button>`
      )
      .join('');
    field.setAttribute('aria-activedescendant', `${optionId}-${selected}`);
    popup.children[selected]?.scrollIntoView({ block: 'nearest' });
  }
  function accept() {
    const entry = suggestions[selected],
      input = field;
    if (!entry || !input?.isConnected || input.readOnly || input.disabled) {
      hide();
      return;
    }
    input.setRangeText(entry.insert, entry.start, entry.end, 'end');
    input.setSelectionRange(entry.start + entry.caret, entry.start + entry.caret);
    input.dispatchEvent(
      new win.InputEvent('input', { bubbles: true, inputType: 'insertReplacementText', data: entry.insert })
    );
    hide();
  }
  function positionSuggestions() {
    if (!field || !popup || popup.hidden) return;
    const caret = locateCaret(field);
    popup.style.left = `${Math.max(8, Math.min(caret.x, win.innerWidth - popup.offsetWidth - 8))}px`;
    popup.style.top = `${
      caret.y + caret.height + popup.offsetHeight + 6 <= win.innerHeight
        ? caret.y + caret.height + 4
        : Math.max(8, caret.y - popup.offsetHeight - 4)
    }px`;
  }
  function complete(input, force = false) {
    if (
      input.readOnly ||
      input.disabled ||
      input.type === 'number' ||
      input !== doc.activeElement ||
      input.selectionStart !== input.selectionEnd
    ) {
      hide();
      return;
    }
    const matches = molangCompletions(input.value, input.selectionStart, names(), force);
    if (!matches.length) {
      hide();
      return;
    }
    if (!popup) {
      popup = doc.createElement('div');
      popup.id = popupId;
      popup.className = 'molang-completions';
      popup.setAttribute('role', 'listbox');
      popup.addEventListener('pointerdown', (event) => {
        const button = event.target.closest('[data-molang-completion]');
        if (!button) return;
        event.preventDefault();
        selected = Number(button.dataset.molangCompletion);
        accept();
      });
      doc.body.append(popup);
    }
    field = input;
    suggestions = matches;
    selected = 0;
    popup.hidden = false;
    input.setAttribute('aria-controls', popup.id);
    input.setAttribute('aria-expanded', 'true');
    renderSuggestions();
    const bounds = input.getBoundingClientRect(),
      width = Math.min(360, win.innerWidth - 16);
    popup.style.width = `${Math.max(Math.min(bounds.width, width), Math.min(245, width))}px`;
    positionSuggestions();
  }
  root.addEventListener('input', (event) => {
    if (!event.target.matches(selector)) return;
    refresh(event.target);
    if (!event.isComposing) complete(event.target);
  });
  root.addEventListener('compositionstart', hide);
  root.addEventListener('compositionend', (event) => {
    if (event.target.matches(selector)) {
      refresh(event.target);
      complete(event.target);
    }
  });
  root.addEventListener(
    'scroll',
    (event) => {
      if (event.target.matches?.(selector)) {
        const mirror = event.target.closest('.molang-editor').querySelector('[data-molang-mirror]');
        mirror.scrollTop = event.target.scrollTop;
        mirror.scrollLeft = event.target.scrollLeft;
        const track = event.target.closest('.molang-editor').querySelector('[data-molang-scroll]');
        if (track && track.scrollLeft !== event.target.scrollLeft) track.scrollLeft = event.target.scrollLeft;
        positionSuggestions();
      } else if (event.target.matches?.('[data-molang-scroll]')) {
        const editor = event.target.closest('.molang-editor'),
          input = editor.querySelector(selector);
        if (!input) return;
        if (input.scrollLeft !== event.target.scrollLeft) input.scrollLeft = event.target.scrollLeft;
        editor.querySelector('[data-molang-mirror]').scrollLeft = input.scrollLeft;
        positionSuggestions();
      } else hide();
    },
    true
  );
  root.addEventListener(
    'wheel',
    (event) => {
      if (!event.shiftKey) return;
      const editor = event.target.closest?.('.molang-editor'),
        input = editor?.querySelector('input[type="text"][data-molang-field]');
      if (!input?.matches(selector)) return;
      event.preventDefault();
      event.stopPropagation();
      const delta =
        (event.deltaY || event.deltaX) * (event.deltaMode === 1 ? 17 : event.deltaMode === 2 ? input.clientWidth : 1);
      input.scrollLeft += delta;
      editor.querySelector('[data-molang-mirror]').scrollLeft = input.scrollLeft;
      inlineScroll(input);
    },
    { passive: false }
  );
  root.addEventListener(
    'keydown',
    (event) => {
      if (!event.target.matches(selector) || event.isComposing || event.target.readOnly || event.target.disabled)
        return;
      if (event.target.type !== 'number' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        const input = event.target,
          edit = molangBracketEdit(input.value, input.selectionStart, input.selectionEnd, event.key);
        if (edit) {
          event.preventDefault();
          event.stopImmediatePropagation();
          hide();
          input.setRangeText(edit.text, edit.start, edit.end, 'end');
          input.setSelectionRange(edit.selectionStart, edit.selectionEnd);
          input.dispatchEvent(new win.InputEvent('input', { bubbles: true, inputType: 'insertText', data: edit.text }));
          return;
        }
      }
      if (event.ctrlKey && event.code === 'Space') {
        event.preventDefault();
        event.stopImmediatePropagation();
        complete(event.target, true);
        return;
      }
      const showing = popup && !popup.hidden && field === event.target;
      if (
        event.target.hasAttribute('data-molang-multiline') &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        (event.key === 'Enter' || (event.key === 'Tab' && (!showing || event.shiftKey)))
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
        hide();
        const input = event.target;
        const edit = molangIndentEdit(input.value, input.selectionStart, input.selectionEnd, event.key, event.shiftKey);
        input.setRangeText(edit.text, edit.start, edit.end, 'end');
        input.setSelectionRange(edit.selectionStart, edit.selectionEnd);
        input.dispatchEvent(new win.InputEvent('input', { bubbles: true, inputType: 'insertText', data: edit.text }));
        return;
      }
      if (!showing) return;
      if (event.key === 'Tab' && event.shiftKey) {
        hide();
        return;
      }
      if (!['ArrowUp', 'ArrowDown', 'Tab', 'Escape'].includes(event.key)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.key === 'Tab') accept();
      else if (event.key === 'Escape') hide();
      else {
        selected = (selected + (event.key === 'ArrowUp' ? -1 : 1) + suggestions.length) % suggestions.length;
        renderSuggestions();
      }
    },
    true
  );
  root.addEventListener('keyup', (event) => {
    if (event.target.matches(selector) && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key))
      complete(event.target);
  });
  root.addEventListener('focusout', hide);
  doc.addEventListener(
    'pointerdown',
    (event) => {
      if (field && event.target !== field && !popup?.contains(event.target)) hide();
    },
    true
  );
  win.addEventListener('resize', hide);
  const resizeObserver = new win.ResizeObserver(() => {
    for (const input of root.querySelectorAll(selector))
      if (input.tagName === 'INPUT' && input.type === 'text') inlineScroll(input);
  });
  resizeObserver.observe(root);
  return { refresh, hide };
}
