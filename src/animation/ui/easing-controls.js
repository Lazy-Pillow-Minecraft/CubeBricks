import { EASING_FAMILIES } from '../curves/easing.js';
import { easingFamily, easingMode } from './easing-icons.js';

export function bindEasingControls(root) {
  function choose(button) {
    const field = root.querySelector('[data-animation-easing]');
    if (!field) return;
    const family = button.dataset.easingFamily || easingFamily(field.value);
    const mode = button.dataset.easingMode || easingMode(field.value);
    const type = EASING_FAMILIES.includes(family) ? `ease${mode}${family}` : family;
    if (type === field.value) return;
    const selector = button.dataset.easingFamily ? `[data-easing-family="${family}"]` : `[data-easing-mode="${mode}"]`;
    field.value = type;
    field.dispatchEvent(new root.ownerDocument.defaultView.Event('change', { bubbles: true }));
    root.querySelector(selector)?.focus({ preventScroll: true });
  }
  root.addEventListener('click', (event) => {
    const button = event.target.closest('[data-easing-family], [data-easing-mode]');
    if (button) choose(button);
  });
  root.addEventListener('keydown', (event) => {
    const button = event.target.closest('[data-easing-family], [data-easing-mode]');
    if (!button || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    const buttons = [...button.parentElement.querySelectorAll('button')],
      index = buttons.indexOf(button);
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? buttons.length - 1
          : (index + (['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : -1) + buttons.length) % buttons.length;
    choose(buttons[next]);
  });
}
