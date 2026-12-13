import { mobileEnabled } from './environment.js';
import { translateUiText } from '../common/config/app-config.js';

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const point = (event) => ({ x: event.clientX, y: event.clientY });
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const pair = ([a, b]) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, span: distance(a, b) });
const tapDuration = 300;
const tapDistance = 12;
const modifierLabels = { shiftKey: 'Shift', ctrlKey: 'Ctrl', altKey: 'Alt' };

export function bindMobileTouch({
  state,
  sceneCanvas,
  texturePreview,
  sceneRenderer,
  cancelCameraFocus,
  bakeCameraPan,
  scheduleSceneRender,
  clientToTextureUv,
  getTextureViewLayout,
  updateTextureStageTransform,
  undo,
  redo
}) {
  if (!mobileEnabled) return;
  const viewport = sceneCanvas.parentElement;
  const actions = document.createElement('div');
  actions.className = 'mobile-viewport-actions';
  viewport.append(actions);
  function toggle(label, content) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'tool';
    button.title = label;
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-pressed', 'false');
    button.append(content);
    button.addEventListener('click', () => {
      button.setAttribute('aria-pressed', String(button.classList.toggle('active')));
    });
    return button;
  }
  const modifiers = Object.entries(modifierLabels).map(([key, label]) => [key, toggle(label, label[0])]);
  const keys = document.createElement('div');
  keys.className = 'mobile-modifier-keys';
  keys.append(...modifiers.map(([, button]) => button));
  const icon = document.createElement('span');
  icon.className = 'ui-mask-icon';
  icon.setAttribute('aria-hidden', 'true');
  const select = toggle(translateUiText('框選'), icon);
  select.classList.add('mobile-box-select');
  actions.append(keys, select);

  function applyModifiers(event) {
    if (!event.target.closest?.('.workspace') || actions.contains(event.target)) return;
    for (const [key, button] of modifiers)
      if (button.classList.contains('active') && !event[key]) Object.defineProperty(event, key, { value: true });
  }
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'click', 'contextmenu', 'wheel'])
    window.addEventListener(type, applyModifiers, true);

  const synthetic = new WeakSet();
  const active = new Map();
  let surface = null;
  let multi = false;
  let previous = null;
  let longPress = null;
  let suppressClickUntil = 0;
  let gesture = null;

  function send(type, touch, target, original = touch.event) {
    const event = new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerType: 'touch',
      isPrimary: true,
      pointerId: original.pointerId,
      button: 0,
      buttons: type === 'pointerdown' ? 1 : 0,
      clientX: original.clientX,
      clientY: original.clientY,
      pressure: original.pressure,
      shiftKey: original.shiftKey,
      ctrlKey: original.ctrlKey,
      altKey: original.altKey,
      metaKey: original.metaKey
    });
    if (touch.boxSelect) Object.defineProperty(event, 'mobileBoxSelect', { value: true });
    synthetic.add(event);
    target.dispatchEvent(event);
  }

  function beginSingle(touch) {
    if (touch.started) return;
    touch.started = true;
    send('pointerdown', touch, touch.target);
  }

  function stop(event) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  function cancelLongPress() {
    clearTimeout(longPress?.timer);
    longPress = null;
  }

  function armContextMenu(event, target, touch) {
    cancelLongPress();
    const origin = point(event);
    longPress = {
      id: event.pointerId,
      origin,
      timer: setTimeout(() => {
        longPress = null;
        if (touch) {
          if (touch.started) send('pointercancel', touch, touch.capture);
          touch.cancelled = true;
        }
        suppressClickUntil = performance.now() + 700;
        target.dispatchEvent(
          new MouseEvent('contextmenu', {
            bubbles: true,
            cancelable: true,
            button: 2,
            clientX: origin.x,
            clientY: origin.y
          })
        );
      }, 520)
    };
  }

  window.addEventListener(
    'pointerdown',
    (event) => {
      if (synthetic.has(event) || event.pointerType !== 'touch') return;
      if (
        event.target.closest('button, input, select, textarea') &&
        !event.target.closest('[data-home-project], [data-animation-key], [data-animation-segment]')
      )
        return;
      const texture = texturePreview.contains(event.target);
      const scene = event.target === sceneCanvas || event.target.closest('#transformGizmo');
      const nextSurface = texture ? texturePreview : scene ? sceneCanvas : null;
      if (!nextSurface) {
        const target = event.target.closest(
          '[data-home-project], .outliner-list, [data-animation-key], [data-animation-segment], .texture-list'
        );
        if (target) armContextMenu(event, event.target);
        return;
      }
      if (active.size && surface !== nextSurface) return stop(event);
      surface = nextSurface;
      if (!active.size)
        gesture = { startedAt: performance.now(), fingers: 0, tap: Boolean(scene) };
      const boxSelect = scene && ['edit', 'uv', 'animate'].includes(state.mode) && select.classList.contains('active');
      const target = boxSelect ? sceneCanvas : event.target;
      const touch = {
        event,
        target,
        capture: texture ? texturePreview : target.closest('#transformGizmo') || sceneCanvas,
        position: point(event),
        boxSelect,
        started: false,
        cancelled: false
      };
      active.set(event.pointerId, touch);
      gesture.fingers = Math.max(gesture.fingers, active.size);
      if (active.size > 1) {
        cancelLongPress();
        if (!multi) {
          for (const item of active.values())
            if (item.started && !item.cancelled) {
              gesture.tap = false;
              send('pointercancel', item, item.capture);
              item.cancelled = true;
            }
          if (!texture) {
            cancelCameraFocus();
            bakeCameraPan();
          }
        }
        multi = true;
        previous = pair([...active.values()].slice(0, 2).map((item) => item.position));
        return stop(event);
      }
      // Wait for a single-finger action to distinguish it from a multi-finger tap.
      if (scene || state.mode === 'paint') {
        if (target === sceneCanvas || texture) armContextMenu(event, target, touch);
        return stop(event);
      }
      touch.started = true;
    },
    true
  );

  window.addEventListener(
    'pointermove',
    (event) => {
      if (synthetic.has(event) || event.pointerType !== 'touch') return;
      const touch = active.get(event.pointerId);
      const position = point(event);
      if (longPress?.id === event.pointerId && distance(position, longPress.origin) > 8) cancelLongPress();
      if (!touch) return;
      touch.position = position;
      const movement = distance(position, point(touch.event));
      if (movement > tapDistance) gesture.tap = false;
      if (multi) {
        if (gesture.tap && performance.now() - gesture.startedAt <= tapDuration) return stop(event);
        if (active.size >= 2) {
          const next = pair([...active.values()].slice(0, 2).map((item) => item.position));
          if (previous) {
            const factor = previous.span > 4 && next.span > 4 ? next.span / previous.span : 1;
            if (surface === sceneCanvas) {
              const frame = sceneRenderer.getCameraFrame();
              if (!frame) return stop(event);
              state.target = state.target.map(
                (value, axis) =>
                  value +
                  (-frame.right[axis] * (next.x - previous.x) + frame.up[axis] * (next.y - previous.y)) *
                    frame.worldPerPixel
              );
              state.zoom = clamp(state.zoom * factor, 0.002, 100);
              scheduleSceneRender();
            } else {
              const before = clientToTextureUv(previous.x, previous.y);
              state.textureView.zoom = clamp(state.textureView.zoom * factor, 0.05, 64);
              updateTextureStageTransform();
              const after = clientToTextureUv(next.x, next.y);
              const scale = getTextureViewLayout()?.scale;
              if (before && after && scale) {
                state.textureView.panX += (after[0] - before[0]) * scale;
                state.textureView.panY += (after[1] - before[1]) * scale;
                updateTextureStageTransform();
              }
            }
          }
          previous = next;
        }
        return stop(event);
      }
      if (touch.cancelled) return stop(event);
      if (!touch.started) {
        if (movement < 6) return stop(event);
        gesture.tap = false;
        beginSingle(touch);
        if (touch.boxSelect && event.target !== sceneCanvas) {
          send('pointermove', touch, sceneCanvas, event);
          return stop(event);
        }
      }
    },
    true
  );

  function release(event) {
    if (synthetic.has(event) || event.pointerType !== 'touch') return;
    if (longPress?.id === event.pointerId) cancelLongPress();
    const touch = active.get(event.pointerId);
    if (!touch) return;
    if (event.type === 'pointercancel' || touch.cancelled || distance(point(event), point(touch.event)) > tapDistance)
      gesture.tap = false;
    active.delete(event.pointerId);
    const blocked = multi || touch.cancelled;
    if (active.size < 2) previous = null;
    if (!active.size) {
      const { fingers, tap, startedAt } = gesture;
      gesture = null;
      multi = false;
      surface = null;
      if (tap && performance.now() - startedAt <= tapDuration) {
        if (fingers === 2) void undo();
        if (fingers === 3) void redo();
      }
    }
    if (blocked) return stop(event);
    if (!touch.started && event.type === 'pointerup') {
      beginSingle(touch);
      send('pointerup', touch, touch.capture, event);
      stop(event);
    }
  }
  window.addEventListener('pointerup', release, true);
  window.addEventListener('pointercancel', release, true);
  window.addEventListener(
    'click',
    (event) => {
      if (event.pointerType === 'touch' && performance.now() < suppressClickUntil) stop(event);
    },
    true
  );
}
