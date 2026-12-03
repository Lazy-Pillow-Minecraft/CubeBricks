import { ANIMATION_CHANNELS } from '../channels.js';
import { molangNames } from '../../common/molang/syntax.js';
import { createMolangEditor } from '../../screen/molang-editor/controller.js';
import { inlineMolang } from '../../common/molang/format.js';
import { keyedChannel } from '../model.js';
import { createAnimationValueEditor } from './value-editor.js';

export function animationPropertyValue(source) {
  if (!source.trim()) return undefined;
  return Number.isFinite(Number(source)) ? Number(source) : source;
}

export function createAnimationPropertyEditor({
  root,
  activeClip,
  escapeHtml,
  evaluateValue,
  externalNames = () => [],
  expressionsEnabled = () => true
}) {
  const fields = root.ownerDocument.createElement('div');
  fields.className = 'animation-property-fields';
  root.replaceChildren(fields);
  const expanded = new Set();
  let completionNames = [];
  // Discover cross-channel variables once on focus, not by walking an entire
  // clip for each typed character. Current-field names are added by completion.
  root.addEventListener('focusin', (event) => {
    if (!expressionsEnabled() || !event.target.matches('[data-molang-field]:not([data-animation-curve-function])'))
      return;
    const sources = [];
    for (const track of Object.values(activeClip()?.tracks || {}))
      for (const channel of ANIMATION_CHANNELS)
        for (const key of track[channel] || [])
          for (const value of [...key.value, ...(key.pre || [])]) if (typeof value === 'string') sources.push(value);
    completionNames = molangNames(sources).concat(externalNames());
  });
  const editor = createMolangEditor({
    root,
    escapeHtml,
    names: () => completionNames,
    selector: '[data-molang-field]:not([data-animation-curve-function], [data-drawing-molang])'
  });
  const detail = createAnimationValueEditor({
    root,
    fields,
    activeClip,
    editor,
    evaluateValue,
    enabled: expressionsEnabled
  });
  const identity = (uid, channel) => `${uid}:${channel}`;
  function fieldMarkup(uid, channel, axis, open, side = 'post') {
    const data = `data-animation-channel="${channel}" data-animation-side="${side}" data-group-uid="${escapeHtml(uid)}" data-axis="${axis}" ${expressionsEnabled() ? 'data-molang-field' : ''} spellcheck="false" autocomplete="off" autocapitalize="off" placeholder="-" maxlength="16384" aria-label="${'XYZ'[axis]}"`;
    const control = `<input type="number" step="${channel === 'scale' ? '.01' : channel === 'rotation' ? '1' : '.1'}" ${data} />`;
    return `<label class="axis-${'xyz'[axis]}"><span>${'XYZ'[axis]}</span><div class="molang-editor is-number"><pre data-molang-mirror aria-hidden="true" translate="no"></pre>${control}</div></label>`;
  }
  function groupMarkup(group, selectedChannel, key) {
    const split = Boolean(key?.pre);
    const rows = (split ? ['pre', 'post'] : ['post'])
      .map((side) => {
        const channel = selectedChannel;
        const open = expanded.has(identity(group.uid, channel));
        const row = `<div class="animation-vector-row${open ? ' is-expanded' : ''}" data-animation-property="${channel}" data-animation-side="${side}">
        <span class="animation-channel-name">ui.animation-${channel}</span>
        <div class="axis-inputs">${[0, 1, 2].map((axis) => fieldMarkup(group.uid, channel, axis, open, side)).join('')}</div>
        <button type="button" class="animation-channel-toggle" data-animation-expand="${channel}" data-group-uid="${escapeHtml(group.uid)}"
          aria-expanded="${open}" title="ui.expand-or-collapse"><span class="animation-channel-triangle" aria-hidden="true"></span></button></div>`;
        return split
          ? `<section class="animation-key-side"><div class="animation-key-side-heading"><span>ui.animation-key-${side}</span>${side === 'post' ? '<span class="animation-key-alt-hint">ui.animation-key-alt-edit</span>' : ''}</div>${row}</section>`
          : row;
      })
      .join('');
    return `<section class="animation-group-properties"><div class="animation-group-heading"><strong>${escapeHtml(group.name)}</strong><button type="button" class="animation-key-difference-toggle" data-animation-difference data-group-uid="${escapeHtml(group.uid)}" data-channel="${selectedChannel}" data-animation-frame="${key?.frame ?? 0}" aria-pressed="${split}" title="ui.animation-key-difference" aria-label="ui.animation-key-difference"><span aria-hidden="true"></span></button></div>${rows}</section>`;
  }
  function syncField(input, value) {
    if (input === root.ownerDocument.activeElement) return;
    if (!expressionsEnabled()) {
      input.type = 'number';
      input.readOnly = false;
      input.value =
        value !== undefined && Number.isFinite(Number(value)) ? String(Number(Number(value).toFixed(5))) : '';
      return;
    }
    if (input.tagName !== 'TEXTAREA') {
      const type = typeof value === 'string' ? 'text' : 'number';
      if (input.type !== type) input.type = type;
      if (type === 'text') input.classList.remove('numeric-control');
    }
    input.readOnly = false;
    input.value =
      value === undefined ? '' : typeof value === 'string' ? inlineMolang(value) : String(Number(value.toFixed(5)));
    editor.refresh(input);
  }
  root.addEventListener('click', (event) => {
    const button = event.target.closest('[data-animation-expand]');
    if (!button) return;
    const uid = button.dataset.groupUid,
      channel = button.dataset.animationExpand;
    const key = identity(uid, channel),
      open = !expanded.has(key);
    if (open) expanded.add(key);
    else expanded.delete(key);
    for (const row of fields.querySelectorAll('[data-animation-property]')) {
      const side = row.dataset.animationSide || 'post',
        inputs = [...row.querySelectorAll('[data-animation-channel]')];
      const frames = inputs.map((input) => input.dataset.animationFrame);
      const values = inputs.map(
        (input, axis) => keyedChannel(activeClip(), uid, channel, Number(frames[axis]), side)?.[axis]
      );
      row.classList.toggle('is-expanded', open);
      row.querySelector('[data-animation-expand]').setAttribute('aria-expanded', String(open));
      row.querySelector('.axis-inputs').innerHTML = [0, 1, 2]
        .map((axis) => fieldMarkup(uid, channel, axis, open, side))
        .join('');
      row.querySelectorAll('[data-animation-channel]').forEach((input, axis) => {
        input.dataset.animationFrame = frames[axis];
        syncField(input, values[axis]);
      });
    }
    editor.hide();
  });
  return {
    fields,
    groupMarkup,
    syncField,
    refreshDetail: detail.refresh,
    reset: () => {
      expanded.clear();
      completionNames = [];
      editor.hide();
      detail.clear();
    }
  };
}
