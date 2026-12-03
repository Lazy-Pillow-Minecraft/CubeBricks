import { formatMolang } from '../../common/molang/format.js';
import { keyedChannel } from '../model.js';

export function createAnimationValueEditor({ root, fields, activeClip, editor, evaluateValue, enabled = () => true }) {
  const detail = root.ownerDocument.createElement('section');
  detail.className = 'animation-value-detail';
  detail.hidden = true;
  detail.innerHTML = `<output class="animation-value-result" aria-label="ui.animation-evaluated-value" translate="no" hidden></output>
    <div class="molang-editor"><pre data-molang-mirror aria-hidden="true" translate="no"></pre>
    <textarea rows="5" data-animation-detail data-molang-field data-molang-multiline spellcheck="false"
      autocomplete="off" autocapitalize="off" placeholder="-" maxlength="16384" aria-label="ui.animation-value-editor"></textarea></div>`;
  root.append(detail);
  const input = detail.querySelector('textarea'),
    result = detail.querySelector('output');
  const UNSET = Symbol('unselected source');
  let target = null,
    context = null,
    lastSource = UNSET;
  const matches = (field) =>
    target &&
    field.dataset.groupUid === target.uid &&
    field.dataset.animationChannel === target.channel &&
    Number(field.dataset.axis) === target.axis &&
    (field.dataset.animationSide || 'post') === target.side;
  function refresh() {
    if (!enabled()) {
      clear();
      return;
    }
    const clip = activeClip();
    if (
      !target ||
      !context ||
      clip?.uid !== target.clipUid ||
      context.multiple ||
      !context.selected.includes(target.uid) ||
      context.channel !== target.channel
    ) {
      clear();
      return;
    }
    if (!context.split) target.side = 'post';
    const source =
      context.channel && context.channel !== target.channel
        ? undefined
        : keyedChannel(clip, target.uid, target.channel, context.frame, target.side)?.[target.axis];
    const expression = typeof source === 'string' && Boolean(source.trim()) && !Number.isFinite(Number(source));
    const editing = input === root.ownerDocument.activeElement;
    if (!editing && (detail.hidden || source !== lastSource)) {
      input.value =
        source === undefined
          ? ''
          : expression
            ? source.includes('\n')
              ? source
              : formatMolang(source)
            : String(source);
      input.scrollTop = input.scrollLeft = 0;
    }
    lastSource = source;
    input.dataset.animationChannel = target.channel;
    input.dataset.groupUid = target.uid;
    input.dataset.axis = String(target.axis);
    input.dataset.animationFrame = String(context.frame);
    input.dataset.animationSide = target.side;
    detail.hidden = false;
    result.hidden = !expression;
    if (expression) {
      const value = evaluateValue(target.uid, target.channel, target.axis);
      const text = `= ${Number.isFinite(value) ? Number(value.toFixed(6)) : '-'}`;
      if (result.textContent !== text) result.textContent = text;
    }
    for (const field of fields.querySelectorAll('[data-animation-channel]'))
      field.classList.toggle('is-property-target', Boolean(matches(field)));
    // Highlight only when source changes; playback updates the read-only result
    // without rebuilding the code, resetting its scroll or moving the caret.
    if (detail.querySelector('[data-molang-mirror]').dataset.source !== input.value) editor.refresh(input);
  }
  function clear() {
    target = null;
    lastSource = UNSET;
    detail.hidden = true;
    for (const field of fields.querySelectorAll('.is-property-target')) field.classList.remove('is-property-target');
    delete input.dataset.animationChannel;
  }
  fields.addEventListener('focusin', (event) => {
    if (!enabled()) return;
    const field = event.target.closest('[data-animation-channel]');
    if (!field || !activeClip()) return;
    const next = {
      uid: field.dataset.groupUid,
      channel: field.dataset.animationChannel,
      axis: Number(field.dataset.axis),
      side: field.dataset.animationSide || 'post',
      clipUid: activeClip().uid
    };
    if (!matches(field) || target.clipUid !== next.clipUid) lastSource = UNSET;
    target = next;
    refresh();
  });
  return {
    refresh(next) {
      if (context && (context.frame !== next.frame || context.clipUid !== next.clipUid)) {
        if (input === root.ownerDocument.activeElement) input.blur();
        lastSource = UNSET;
      }
      context = next;
      refresh();
    },
    clear
  };
}
