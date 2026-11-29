import { ANIMATION_CHANNELS } from './channels.js';
import { molangNames } from '../common/molang/syntax.js';
import { createMolangEditor } from '../screen/molang-editor/controller.js';
import { inlineMolang } from '../common/molang/format.js';
import { keyedChannel } from './model.js';
import { createAnimationValueEditor } from './value-editor.js';

export function animationPropertyValue(source) {
  if (!source.trim()) return undefined;
  return Number.isFinite(Number(source)) ? Number(source) : source;
}

export function createAnimationPropertyEditor({ root, activeClip, escapeHtml, evaluateValue, externalNames = () => [] }) {
  const fields = root.ownerDocument.createElement('div');
  fields.className = 'animation-property-fields'; root.replaceChildren(fields);
  const expanded = new Set();
  let completionNames = [];
  // Discover cross-channel variables once on focus, not by walking an entire
  // clip for each typed character. Current-field names are added by completion.
  root.addEventListener('focusin', event => {
    if (!event.target.matches('[data-molang-field]:not([data-animation-curve-function])')) return;
    const sources = [];
    for (const track of Object.values(activeClip()?.tracks || {})) for (const channel of ANIMATION_CHANNELS)
      for (const key of track[channel] || []) for (const value of [...key.value, ...(key.pre || [])])
        if (typeof value === 'string') sources.push(value);
    completionNames = molangNames(sources).concat(externalNames());
  });
  const editor = createMolangEditor({ root, escapeHtml, names: () => completionNames, selector: '[data-molang-field]:not([data-animation-curve-function], [data-drawing-molang])' });
  const detail = createAnimationValueEditor({ root, fields, activeClip, editor, evaluateValue });
  const identity = (uid, channel) => `${uid}:${channel}`;
  function fieldMarkup(uid, channel, axis, open) {
    const data = `data-animation-channel="${channel}" data-group-uid="${escapeHtml(uid)}" data-axis="${axis}" data-molang-field spellcheck="false" autocomplete="off" autocapitalize="off" placeholder="-" maxlength="16384" aria-label="${'XYZ'[axis]}"`;
    const control = `<input type="number" step="${channel === 'scale' ? '.01' : channel === 'rotation' ? '1' : '.1'}" ${data} />`;
    return `<label class="axis-${'xyz'[axis]}"><span>${'XYZ'[axis]}</span><div class="molang-editor is-number"><pre data-molang-mirror aria-hidden="true" translate="no"></pre>${control}</div></label>`;
  }
  function groupMarkup(group, selectedChannel) {
    const rows = [selectedChannel].map(channel => {
      const open = expanded.has(identity(group.uid, channel));
      return `<div class="animation-vector-row${open ? ' is-expanded' : ''}" data-animation-property="${channel}">
        <span class="animation-channel-name">ui.animation-${channel}</span>
        <div class="axis-inputs">${[0, 1, 2].map(axis => fieldMarkup(group.uid, channel, axis, open)).join('')}</div>
        <button type="button" class="animation-channel-toggle" data-animation-expand="${channel}" data-group-uid="${escapeHtml(group.uid)}"
          aria-expanded="${open}" title="ui.expand-or-collapse"><span class="animation-channel-triangle" aria-hidden="true"></span></button></div>`;
    }).join('');
    return `<section class="animation-group-properties"><strong>${escapeHtml(group.name)}</strong>${rows}</section>`;
  }
  function syncField(input, value) {
    if (input === root.ownerDocument.activeElement) return;
    if (input.tagName !== 'TEXTAREA') {
      const type = typeof value === 'string' ? 'text' : 'number';
      if (input.type !== type) input.type = type;
      if (type === 'text') input.classList.remove('numeric-control');
    }
    input.readOnly = false;
    input.value = value === undefined ? '' : typeof value === 'string' ? inlineMolang(value) : String(Number(value.toFixed(5)));
    editor.refresh(input);
  }
  root.addEventListener('click', event => {
    const button = event.target.closest('[data-animation-expand]');
    if (!button) return;
    const row = button.closest('[data-animation-property]'), uid = button.dataset.groupUid, channel = button.dataset.animationExpand;
    const key = identity(uid, channel), open = !expanded.has(key);
    if (open) expanded.add(key); else expanded.delete(key);
    const inputs = [...row.querySelectorAll('[data-animation-channel]')];
    const frames = inputs.map(input => input.dataset.animationFrame);
    const values = inputs.map((input, axis) => keyedChannel(activeClip(), uid, channel, Number(frames[axis]))?.[axis]);
    row.classList.toggle('is-expanded', open); button.setAttribute('aria-expanded', String(open));
    row.querySelector('.axis-inputs').innerHTML = [0, 1, 2].map(axis => fieldMarkup(uid, channel, axis, open)).join('');
    row.querySelectorAll('[data-animation-channel]').forEach((input, axis) => {
      input.dataset.animationFrame = frames[axis]; syncField(input, values[axis]);
    });
    editor.hide();
  });
  return { fields, groupMarkup, syncField, refreshDetail: detail.refresh,
    reset: () => { expanded.clear(); editor.hide(); detail.clear(); } };
}
