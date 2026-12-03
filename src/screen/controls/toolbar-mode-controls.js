import { createWheelHoverGate, scrollWheelParent } from '../number-input/wheel-hover.js';

// Keep a single hover delay across the buttons and an open popover. Fine
// trackpad deltas accumulate; changing an option never restarts the delay.
function bindCyclingWheel(root, options, current, select) {
  const hover = createWheelHoverGate();
  let remainder = 0,
    previousAt = 0;
  root.addEventListener('pointerenter', () => hover.enter(root));
  root.addEventListener('pointerleave', () => {
    hover.clear();
    remainder = 0;
  });
  root.addEventListener(
    'wheel',
    (event) => {
      const delta = event.deltaY || event.deltaX;
      if (root.hidden || !delta) return;
      event.preventDefault();
      event.stopPropagation();
      if (!hover.ready(root)) {
        remainder = 0;
        scrollWheelParent(root, event);
        return;
      }
      if (event.timeStamp - previousAt > 180 || Math.sign(remainder) !== Math.sign(delta)) remainder = 0;
      previousAt = event.timeStamp;
      remainder += event.deltaMode || Math.abs(delta) >= 40 ? Math.sign(delta) * 40 : delta;
      const ticks = Math.trunc(remainder / 40);
      if (!ticks) return;
      remainder -= ticks * 40;
      const enabled = options.filter((button) => !button.disabled && !button.hidden);
      if (!enabled.length) return;
      const index = current(enabled);
      select(enabled[(((index + ticks) % enabled.length) + enabled.length) % enabled.length]);
    },
    { passive: false }
  );
  window.addEventListener('blur', () => {
    hover.clear();
    remainder = 0;
  });
}

export function updateTransformSpaceHighlight(root) {
  const active = root?.querySelector?.('[data-transform-space].active');
  if (!active?.offsetWidth) return;
  root.style.setProperty('--space-highlight-x', `${active.offsetLeft}px`);
  root.style.setProperty('--space-highlight-width', `${active.offsetWidth}px`);
  root.dataset.highlightReady = 'true';
}

export function bindToolbarModeControls({ state, $, $$, updateRenderModeControl, setRenderModeMenu, renderScene }) {
  const renderRoot = $('#viewportRenderMenu'),
    renderMenu = $('#renderModeMenu');
  const renderOptions = $$('[data-render-mode]');
  function applyRenderMode(button, closeMenu = false) {
    state.renderMode = button.dataset.renderMode;
    updateRenderModeControl();
    if (closeMenu) setRenderModeMenu(false);
    renderScene();
  }
  $('#renderModeButton').addEventListener('click', (event) => {
    event.stopPropagation();
    setRenderModeMenu(renderMenu.hidden);
  });
  for (const button of renderOptions)
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      applyRenderMode(button, true);
    });
  bindCyclingWheel(
    renderRoot,
    renderOptions,
    (options) => options.findIndex((button) => button.dataset.renderMode === state.renderMode),
    applyRenderMode
  );

  const spaceRoot = $('#transformSpaceControl'),
    spaceOptions = $$('[data-transform-space]');
  bindCyclingWheel(
    spaceRoot,
    spaceOptions,
    (options) => options.findIndex((button) => button.dataset.transformSpace === state.transformSpace),
    (button) => button.click()
  );
  const refreshHighlight = () => updateTransformSpaceHighlight(spaceRoot);
  const observer = new ResizeObserver(refreshHighlight);
  observer.observe(spaceRoot);
  for (const button of spaceOptions) observer.observe(button);
  refreshHighlight();
}
