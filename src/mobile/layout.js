import { mobileDockProfile, mobileEnabled, mobileOrientation } from './environment.js';

const choices = ['keep', 'edit', 'paint', 'animate', 'uv', 'display'];
const storageKey = 'cubebricks.mobile.rotation.v1';
const dividerStorageKey = 'cubebricks.mobile.portrait-dividers.v1';

function bindPortraitDividers(workspace, state, onLayoutChange) {
  const dividers = [0.5, 0.75];
  try {
    const saved = JSON.parse(localStorage.getItem(dividerStorageKey));
    if (Array.isArray(saved) && saved[0] >= 0.15 && saved[1] - saved[0] >= 0.1 && saved[1] <= 0.9)
      dividers.splice(0, 2, ...saved.slice(0, 2));
  } catch {
    // Use the default 2:1:1 layout when the stored positions are unavailable.
  }
  const apply = () => {
    workspace.style.setProperty('--mobile-portrait-upper', `${dividers[0] * 100}%`);
    workspace.style.setProperty('--mobile-portrait-lower', `${dividers[1] * 100}%`);
  };
  const save = () => {
    try {
      localStorage.setItem(dividerStorageKey, JSON.stringify(dividers));
    } catch {
      // The current positions still apply for this session.
    }
  };
  for (const [index, name] of ['上方', '下方'].entries()) {
    const divider = document.createElement('div');
    divider.className = `mobile-dock-divider mobile-dock-divider-${index === 0 ? 'upper' : 'lower'}`;
    divider.setAttribute('role', 'separator');
    divider.setAttribute('aria-label', `調整${name}停靠分隔線`);
    divider.tabIndex = 0;
    workspace.append(divider);
    let drag;
    const change = (value, height) => {
      const gap = Math.max(0.1, Math.min(0.2, 64 / height));
      const min = index === 0 ? 0.15 : dividers[0] + gap;
      const max = index === 0 ? dividers[1] - gap : 1 - gap;
      dividers[index] = Math.round(Math.max(min, Math.min(max, value)) * 1000) / 1000;
      apply();
      onLayoutChange();
    };
    divider.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || drag || state.layoutResizing) return;
      event.preventDefault();
      drag = { id: event.pointerId, y: event.clientY, value: dividers[index], height: workspace.clientHeight };
      state.layoutResizing = true;
      divider.setPointerCapture(event.pointerId);
    });
    divider.addEventListener('pointermove', (event) => {
      if (drag?.id !== event.pointerId) return;
      change(drag.value + (event.clientY - drag.y) / drag.height, drag.height);
    });
    const end = (event) => {
      if (drag?.id !== event.pointerId) return;
      drag = null;
      state.layoutResizing = false;
      save();
    };
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) divider.addEventListener(type, end);
    divider.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
      event.preventDefault();
      change(dividers[index] + (event.key === 'ArrowUp' ? -0.02 : 0.02), workspace.clientHeight);
      save();
    });
  }
  apply();
}

export function bindMobileLayout({ dockManager, setMode, state, applyModePanelVisibility }) {
  if (!mobileEnabled) return;
  bindPortraitDividers(dockManager.root, state, dockManager.onLayoutChange);
  let current = mobileOrientation();
  let preferences = {};
  try {
    preferences = JSON.parse(localStorage.getItem(storageKey)) || {};
  } catch {
    // Missing preferences default to keeping the current mode.
  }
  for (const select of document.querySelectorAll('[data-mobile-rotation]')) {
    const destination = select.dataset.mobileRotation;
    select.value = choices.includes(preferences[destination]) ? preferences[destination] : 'keep';
    select.addEventListener('change', () => {
      preferences[destination] = select.value;
      localStorage.setItem(storageKey, JSON.stringify(preferences));
    });
  }
  let pending = false;
  const update = () => {
    const next = mobileOrientation();
    if (next !== current && (state.dragging || state.layoutResizing)) {
      pending = true;
      return;
    }
    pending = false;
    if (next === current) return;
    current = next;
    document.documentElement.dataset.mobile = next;
    dockManager.setLayoutProfile(mobileDockProfile());
    applyModePanelVisibility();
    const mode = preferences[next];
    if (!state.projectHomeActive && choices.includes(mode) && mode !== 'keep' && mode !== state.mode) {
      const button = document.querySelector(`.mode-tab[data-mode="${mode}"]`);
      if (button && !button.disabled && !button.hidden && button.getClientRects().length) setMode(mode);
    }
  };
  matchMedia('(orientation: portrait)').addEventListener('change', update);
  window.addEventListener('cubebricks:orientation', update);
  for (const type of ['pointerup', 'pointercancel'])
    window.addEventListener(
      type,
      () => {
        if (pending) requestAnimationFrame(update);
      },
      true
    );
}
