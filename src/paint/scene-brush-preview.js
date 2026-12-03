// Hover events share one pending sample. Large screen-space stamps may yield,
// but never accumulate a queue of obsolete pointer positions or idle timers.
export function createSceneBrushPreview({ state, sceneCanvas, sample, scheduleSceneRender }) {
  let pointer = null,
    pending = null,
    running = false,
    dirty = false,
    epoch = 0,
    lines = [];
  function eligible() {
    return (
      pointer &&
      state.mode === 'paint' &&
      ['brush', 'symmetrySmear'].includes(state.tool) &&
      !state.projectHomeActive &&
      !pointer.altKey &&
      !(pointer.buttons & 6) &&
      (!state.dragging || state.dragging.type === 'texture-paint-3d')
    );
  }
  function replace(next) {
    if (
      lines.length === next.length &&
      lines.every(
        (line, index) =>
          line.start.every((n, axis) => n === next[index].start[axis]) &&
          line.end.every((n, axis) => n === next[index].end[axis])
      )
    )
      return;
    lines = next;
    scheduleSceneRender();
  }
  function clear() {
    pointer = null;
    epoch++;
    dirty = false;
    if (pending !== null) cancelAnimationFrame(pending);
    pending = null;
    replace([]);
  }
  async function rebuild() {
    pending = null;
    if (!eligible()) {
      replace([]);
      return;
    }
    running = true;
    dirty = false;
    const generation = epoch,
      project = state.project,
      current = { ...pointer };
    const valid = () =>
      generation === epoch &&
      project === state.project &&
      eligible() &&
      pointer.ctrlKey === current.ctrlKey &&
      pointer.shiftKey === current.shiftKey;
    try {
      const next = await sample(
        current.clientX,
        current.clientY,
        current.ctrlKey,
        () => new Promise((resolve) => requestAnimationFrame(() => resolve(Boolean(valid())))),
        current.shiftKey && !(current.buttons & 1) && !state.dragging
      );
      if (valid()) replace(next);
    } finally {
      running = false;
      if (dirty) refresh();
    }
  }
  function refresh() {
    if (!eligible()) {
      epoch++;
      replace([]);
      return;
    }
    if (running) {
      dirty = true;
      return;
    }
    if (pending === null) pending = requestAnimationFrame(rebuild);
  }
  function update(event) {
    const rect = sceneCanvas.getBoundingClientRect();
    if (
      event.clientX < rect.left ||
      event.clientX >= rect.right ||
      event.clientY < rect.top ||
      event.clientY >= rect.bottom
    )
      return clear();
    pointer = {
      clientX: event.clientX,
      clientY: event.clientY,
      ctrlKey: event.ctrlKey,
      altKey: event.altKey,
      shiftKey: event.shiftKey,
      buttons: event.buttons || 0
    };
    refresh();
  }
  for (const name of ['pointerenter', 'pointermove', 'pointerdown', 'pointerup'])
    sceneCanvas.addEventListener(name, update);
  sceneCanvas.addEventListener('pointerleave', clear);
  sceneCanvas.addEventListener('pointercancel', clear);
  window.addEventListener('blur', clear);
  for (const name of ['keydown', 'keyup'])
    window.addEventListener(name, (event) => {
      if (!pointer || !['Alt', 'Control', 'Shift'].includes(event.key)) return;
      pointer.altKey = event.altKey;
      pointer.ctrlKey = event.ctrlKey;
      pointer.shiftKey = event.shiftKey;
      refresh();
    });
  return { getLines: () => (eligible() ? lines : []), refresh, clear };
}
