const CONTEXT_GRACE_MS = 350;
const CONTEXT_SLOP = 32;

// Canceling pointerdown does not cancel contextmenu. A pen hold may also send
// its menu after pointerup/cancel, when the paint controller has ended already.
export function bindPaintPenInput({ state, eventRoot = window, now = () => performance.now() }) {
  let contact = null,
    recent = null,
    secondary = null;
  const surfaceAt = (target) =>
    target?.closest?.('#texturePreview') || target?.closest?.('#sceneCanvas, #transformGizmo')?.closest('#viewport');
  function clear() {
    contact = recent = secondary = null;
  }
  function observe(event) {
    if (state.mode !== 'paint') return clear();
    if (event.type === 'pointerdown') {
      const surface = surfaceAt(event.target);
      if (surface && event.button === 2) {
        secondary = { surface, at: now(), duringContact: Boolean(contact) };
        return;
      }
      if (surface && event.pointerType === 'pen' && event.button === 0) {
        contact = { pointerId: event.pointerId, surface, x: event.clientX, y: event.clientY };
        recent = secondary = null;
      }
    }
    if (!contact || contact.pointerId !== event.pointerId) return;
    if (event.type === 'pointermove') {
      contact.x = event.clientX;
      contact.y = event.clientY;
    } else if (['pointerup', 'pointercancel', 'lostpointercapture'].includes(event.type)) {
      recent = { ...contact, at: now() };
      contact = null;
    }
  }
  function contextMenu(event) {
    if (state.mode !== 'paint' || (event.button !== 2 && event.pointerType !== 'pen')) return;
    const surface = surfaceAt(event.target);
    if (!surface) return;
    const stamp = now();
    // A new secondary press after contact is an intentional mouse/barrel click.
    // Preserve keyboard menus too (button 0), and never affect the side panels.
    const explicitSecondary =
      secondary?.surface === surface && !secondary.duringContact && stamp - secondary.at <= CONTEXT_GRACE_MS;
    const justEnded =
      !explicitSecondary &&
      recent?.surface === surface &&
      stamp - recent.at <= CONTEXT_GRACE_MS &&
      Math.hypot(event.clientX - recent.x, event.clientY - recent.y) <= CONTEXT_SLOP;
    if (contact?.surface !== surface && !justEnded) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }
  const types = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'lostpointercapture'];
  for (const type of types) eventRoot.addEventListener(type, observe, { capture: true });
  eventRoot.addEventListener('contextmenu', contextMenu, { capture: true });
  eventRoot.addEventListener('blur', clear);
  return () => {
    for (const type of types) eventRoot.removeEventListener(type, observe, { capture: true });
    eventRoot.removeEventListener('contextmenu', contextMenu, { capture: true });
    eventRoot.removeEventListener('blur', clear);
    clear();
  };
}
