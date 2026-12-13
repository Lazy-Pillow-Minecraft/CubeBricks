const tapDistance = 4;
const doubleTapDistance = 14;
const doubleTapTime = 450;

const distanceFrom = (event, press) => Math.hypot(event.clientX - press.x, event.clientY - press.y);

export function bindPenNavigation({ state, sceneCanvas, gizmo, sceneRenderer, startDrag }) {
  const eventRoot = sceneCanvas.ownerDocument.defaultView;
  let spaceHeld = false;
  let blankPress = null;
  let blankTap = null;

  function onPointerDown(event) {
    const previous = blankTap;
    blankPress = blankTap = null;
    if (event.pointerType !== 'pen' || event.button !== 0 || state.dragging || state.projectHomeActive) return;
    const onScene = event.target === sceneCanvas;
    if (!onScene && event.target?.closest?.('#transformGizmo') !== gizmo) return;

    let mode = spaceHeld ? 'pan' : null;
    if (!mode && onScene && !state.axisView && !state.boneEditOwnerUid) {
      const rect = sceneCanvas.getBoundingClientRect();
      const hit = sceneRenderer.pickDetailed(state.project, event.clientX - rect.left, event.clientY - rect.top, false, {
        includeGenerated: !state.modifierResultGhost,
        includeLocked: true
      });
      if (!hit) {
        if (
          previous?.project === state.project &&
          previous.mode === state.mode &&
          event.timeStamp - previous.time <= doubleTapTime &&
          distanceFrom(event, previous) <= doubleTapDistance
        ) {
          mode = 'orbit';
        } else {
          blankPress = {
            pointerId: event.pointerId,
            x: event.clientX,
            y: event.clientY,
            time: event.timeStamp,
            project: state.project,
            mode: state.mode
          };
        }
      }
    }
    if (!mode) return;
    // Claim the second press before a tool can start a box, stroke or gizmo drag.
    event.stopImmediatePropagation();
    sceneCanvas.focus({ preventScroll: true });
    startDrag(event, mode);
  }

  eventRoot.addEventListener('pointerdown', onPointerDown, true);
  eventRoot.addEventListener(
    'pointermove',
    (event) => {
      if (blankPress?.pointerId === event.pointerId && distanceFrom(event, blankPress) >= tapDistance) blankPress = null;
    },
    true
  );
  eventRoot.addEventListener(
    'pointerup',
    (event) => {
      if (blankPress?.pointerId !== event.pointerId) return;
      if (distanceFrom(event, blankPress) < tapDistance && event.timeStamp - blankPress.time <= doubleTapTime)
        blankTap = blankPress;
      blankPress = null;
    },
    true
  );
  const cancelPress = (event) => {
    if (blankPress?.pointerId === event.pointerId) blankPress = null;
  };
  eventRoot.addEventListener('pointercancel', cancelPress, true);
  eventRoot.addEventListener('lostpointercapture', cancelPress, true);
  eventRoot.addEventListener(
    'keydown',
    (event) => {
      if (
        event.code !== 'Space' ||
        event.repeat ||
        event.isComposing ||
        event.target?.closest?.('input, select, textarea, [contenteditable]')
      ) return;
      spaceHeld = true;
      blankTap = blankPress = null;
    },
    true
  );
  eventRoot.addEventListener(
    'keyup',
    (event) => {
      if (event.code === 'Space') spaceHeld = false;
    },
    true
  );
  eventRoot.addEventListener('blur', () => {
    spaceHeld = false;
    blankPress = blankTap = null;
  });
}
