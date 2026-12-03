import { supportsBones, boneRenderMode, BONE_RENDER_MODES } from '../../common/core/bone-display.js';
import { configRegistry, ConfigKey, translateUiKey } from '../../common/config/app-config.js';
import { createWheelHoverGate, scrollWheelParent } from '../number-input/wheel-hover.js';

export function createBoneRenderControl({ state, $, renderScene, closeRenderMenu }) {
  const root = $('#boneRenderControl'),
    button = $('#boneRenderModeButton'),
    menu = $('#boneRenderModeMenu');
  const options = [...menu.querySelectorAll('[data-bone-render-mode]')];
  const wheelHover = createWheelHoverGate();
  let wheelRemainder = 0,
    wheelAt = 0;
  function close(focus = false) {
    menu.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    if (focus) button.focus();
  }
  function refresh() {
    root.hidden = !supportsBones(state.project);
    if (root.hidden) {
      close();
      wheelHover.clear();
      wheelRemainder = 0;
    }
    const mode = boneRenderMode(state);
    $('#boneRenderModeLabel').textContent = translateUiKey(`ui.bone-render-${mode}`);
    button.title = translateUiKey('ui.bone-render-mode');
    button.dataset.tooltip = translateUiKey(`ui.bone-render-${mode}-description`);
    button.setAttribute('aria-label', `${button.title}: ${$('#boneRenderModeLabel').textContent}`);
    for (const option of options) {
      const active = option.dataset.boneRenderMode === mode;
      option.textContent = translateUiKey(`ui.bone-render-${option.dataset.boneRenderMode}-description`);
      option.classList.toggle('active', active);
      option.setAttribute('aria-checked', String(active));
    }
  }
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    closeRenderMenu();
    const open = menu.hidden;
    menu.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
  });
  function applyMode(mode) {
    if (mode === boneRenderMode(state)) return;
    state.boneRenderMode = mode;
    refresh();
    renderScene();
  }
  for (const option of options)
    option.addEventListener('click', (event) => {
      event.stopPropagation();
      applyMode(option.dataset.boneRenderMode);
      close(true);
    });
  root.addEventListener('pointerenter', () => wheelHover.enter(root));
  root.addEventListener('pointerleave', () => {
    wheelHover.clear();
    wheelRemainder = 0;
  });
  root.addEventListener(
    'wheel',
    (event) => {
      if (root.hidden || !event.deltaY) return;
      event.preventDefault();
      event.stopPropagation();
      if (!wheelHover.ready(root)) {
        wheelRemainder = 0;
        scrollWheelParent(root, event);
        return;
      }
      if (event.timeStamp - wheelAt > 180 || Math.sign(wheelRemainder) !== Math.sign(event.deltaY)) wheelRemainder = 0;
      wheelAt = event.timeStamp;
      // Match the standard select controls: one notch per item; accumulate fine
      // trackpad motion without restarting the hover delay after each change.
      wheelRemainder += event.deltaMode || Math.abs(event.deltaY) >= 40 ? Math.sign(event.deltaY) * 40 : event.deltaY;
      const ticks = Math.trunc(wheelRemainder / 40);
      if (!ticks) return;
      wheelRemainder -= ticks * 40;
      closeRenderMenu();
      const index = Math.max(
        0,
        Math.min(BONE_RENDER_MODES.length - 1, BONE_RENDER_MODES.indexOf(boneRenderMode(state)) + ticks)
      );
      applyMode(BONE_RENDER_MODES[index]);
    },
    { passive: false }
  );
  root.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      close(true);
      event.preventDefault();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      closeRenderMenu();
      menu.hidden = false;
      button.setAttribute('aria-expanded', 'true');
      const current = options.indexOf(document.activeElement),
        direction = event.key === 'ArrowDown' ? 1 : -1;
      options[
        current < 0
          ? BONE_RENDER_MODES.indexOf(boneRenderMode(state))
          : (current + direction + options.length) % options.length
      ].focus();
    }
  });
  $('#renderModeButton').addEventListener('click', () => close());
  document.addEventListener('click', (event) => {
    if (!root.contains(event.target)) close();
  });
  configRegistry.subscribe(ConfigKey.LANGUAGE, refresh);
  refresh();
  return { refresh };
}
