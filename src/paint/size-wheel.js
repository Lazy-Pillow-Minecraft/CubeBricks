import { PAINT_SHAPE_TOOLS, PAINT_BRUSH_TOOLS } from '../editor/tool-registry.js';
import { shortcutHeld } from '../screen/shortcuts.js';

export const PAINT_SIZE_WHEEL_COOLDOWN_MS = 200;

// Shared by the 2D and 3D surfaces, before either surface handles navigation.
export function createPaintSizeWheelHandler({
  state,
  sceneCanvas,
  texturePreview,
  sizeInput,
  updateToolOptions,
  updateTextureBrushCursor,
  now = () => performance.now()
}) {
  let remainder = 0,
    previousAt = 0,
    previousSurface = null,
    previousTool = null;
  let blockedUntil = -Infinity;
  const middlePointers = new Map();
  const NodeClass = sceneCanvas.ownerDocument?.defaultView?.Node;
  const surfaceFor = (target) => {
    if (NodeClass && !(target instanceof NodeClass)) return null;
    return sceneCanvas.contains(target) ? sceneCanvas : texturePreview.contains(target) ? texturePreview : null;
  };
  const finishMiddle = (id) => {
    if (middlePointers.get(id)) blockedUntil = now() + PAINT_SIZE_WHEEL_COOLDOWN_MS;
    middlePointers.delete(id);
  };
  const handle = (event) => {
    const surface = surfaceFor(event.target);
    const delta = Number(event.deltaY || event.deltaX || 0);
    if (
      event.defaultPrevented ||
      state.mode !== 'paint' ||
      !surface ||
      !Number.isFinite(delta) ||
      !delta ||
      !shortcutHeld('brushSizeWheel', event) ||
      shortcutHeld('temporaryEyedropper', event) ||
      !(PAINT_BRUSH_TOOLS.includes(state.tool) || PAINT_SHAPE_TOOLS.includes(state.tool))
    ) {
      remainder = 0;
      return false;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    const stamp = now();
    if (middlePointers.size || stamp < blockedUntil || event.buttons & 4) {
      if (middlePointers.size && event.shiftKey) for (const id of middlePointers.keys()) middlePointers.set(id, true);
      remainder = 0;
      return true;
    }
    if (
      surface !== previousSurface ||
      state.tool !== previousTool ||
      stamp - previousAt > 180 ||
      Math.sign(remainder) !== Math.sign(delta)
    )
      remainder = 0;
    previousSurface = surface;
    previousTool = state.tool;
    previousAt = stamp;
    // Normalize mouse notches; accumulate fine trackpad motion instead of
    // treating each tiny delta as an entire pixel of brush-size change.
    remainder += event.deltaMode || Math.abs(delta) >= 40 ? Math.sign(delta) * 40 : delta;
    const ticks = Math.trunc(remainder / 40);
    remainder -= ticks * 40;
    if (!ticks) return true;
    const current = PAINT_BRUSH_TOOLS.includes(state.tool)
      ? state.paintBrushSize
      : state.paintToolSettings[state.tool].size;
    const size = Math.max(1, Math.min(64, (Math.round(Number(current)) || 1) - ticks));
    if (PAINT_BRUSH_TOOLS.includes(state.tool)) state.paintBrushSize = size;
    else state.paintToolSettings[state.tool].size = size;
    sizeInput.value = String(size);
    updateToolOptions();
    if (surface === texturePreview) updateTextureBrushCursor(event);
    return true;
  };
  // This only guards the size-wheel shortcut. Camera/texture panning is never
  // delayed, including a Shift press halfway through an existing middle drag.
  handle.observeNavigation = (event) => {
    const id = event.pointerId ?? 0;
    if (event.type === 'blur') {
      if (event.currentTarget && event.target !== event.currentTarget) return;
      for (const pointer of middlePointers.keys()) finishMiddle(pointer);
      return;
    }
    if (event.type === 'pointerup' || event.type === 'pointercancel') {
      if (event.type === 'pointercancel' || event.button === 1 || !(event.buttons & 4)) finishMiddle(id);
      return;
    }
    if (event.type === 'keydown') {
      if (event.key === 'Shift') for (const pointer of middlePointers.keys()) middlePointers.set(pointer, true);
      return;
    }
    if (event.type === 'pointerdown') {
      if (state.mode === 'paint' && event.button === 1 && surfaceFor(event.target))
        middlePointers.set(id, event.shiftKey === true);
    } else if (event.type === 'pointermove' && middlePointers.has(id)) {
      if (Number.isFinite(event.buttons) && !(event.buttons & 4)) finishMiddle(id);
      else if (event.shiftKey) middlePointers.set(id, true);
    }
  };
  return handle;
}
