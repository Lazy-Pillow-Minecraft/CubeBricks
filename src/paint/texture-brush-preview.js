import { brushPixelOffsets, brushFootprintPixels, pixelBoundarySegments } from './brush-footprint.js';
import { brushPreviewFilter } from './brush-preview-filter.js';
import { textureBrushConnection } from './stroke-connection.js';

export function createTextureBrushPreview({ state, $, textureCanvas, uvEditorController, paintPointFromEvent,
  paintSetting, paintToolErasing, getAlphaCanvas = () => textureCanvas }) {
  let pending = null, lastEvent = null, bound = false;
  function hide() {
    const cursor = $('#textureBrushCursor');
    if (cursor) { cursor.hidden = true; cursor.classList.remove('pixel-footprint'); cursor.replaceChildren(); }
    const preview = $('#texturePreview');
    if (preview) preview.style.cursor = '';
  }
  function clear() {
    if (pending !== null) cancelAnimationFrame(pending);
    pending = null; lastEvent = null;
    hide();
  }
  function draw() {
    pending = null;
    const event = lastEvent, cursor = $('#textureBrushCursor'), preview = $('#texturePreview');
    if (!event || state.mode !== 'paint' || state.tool !== 'brush' || event.altKey || event.buttons & 6 || uvEditorController.textureUvDrag
      || state.alphaLock && paintToolErasing('brush')) return clear();
    if (!uvEditorController.textureViewLayout) return hide();
    const point = paintPointFromEvent(event), asset = state.textureAssets.find(asset => asset._uid === state.activeTextureUid);
    const bounds = preview.getBoundingClientRect(), image = textureCanvas.getBoundingClientRect();
    if (!asset || !image.width || !image.height || point[0] < 0 || point[1] < 0 || point[0] >= textureCanvas.width || point[1] >= textureCanvas.height
      || event.clientX < bounds.left || event.clientY < bounds.top || event.clientX >= bounds.right || event.clientY >= bounds.bottom) return hide();
    const filter = brushPreviewFilter(state, asset, textureCanvas, state.paintIgnoreTransparent ? getAlphaCanvas(asset) : textureCanvas);
    let pixels;
    try { pixels = brushFootprintPixels(point, brushPixelOffsets(paintSetting('brush').size, state.paintBrushShape, state.paintBrushAa),
      { width: textureCanvas.width, height: textureCanvas.height, wrap: asset.mode === 'tiled', allows: filter.allows }); }
    finally { filter.release(); }
    const sx = image.width / textureCanvas.width, sy = image.height / textureCanvas.height;
    const ox = image.left - bounds.left - preview.clientLeft, oy = image.top - bounds.top - preview.clientTop;
    let path = pixelBoundarySegments(pixels, textureCanvas.width).map(([a, b]) =>
      `M${ox + a[0] * sx},${oy + a[1] * sy}L${ox + b[0] * sx},${oy + b[1] * sy}`).join('');
    const previous = event.shiftKey && !(event.buttons & 1) && textureBrushConnection(state.project, asset, textureCanvas);
    if (previous && (previous[0] !== point[0] || previous[1] !== point[1]))
      path += `M${ox + (previous[0] + .5) * sx},${oy + (previous[1] + .5) * sy}L${ox + (point[0] + .5) * sx},${oy + (point[1] + .5) * sy}`;
    cursor.classList.add('pixel-footprint');
    cursor.style.left = cursor.style.top = '0px'; cursor.style.width = cursor.style.height = '100%';
    if (!cursor.firstElementChild) cursor.innerHTML = '<svg width="100%" height="100%" aria-hidden="true"><path fill="none" stroke="white" stroke-width="2" vector-effect="non-scaling-stroke" /></svg>';
    const outline = cursor.firstElementChild.firstElementChild;
    if (outline.getAttribute('d') !== path) outline.setAttribute('d', path);
    cursor.hidden = !path; preview.style.cursor = 'none';
  }
  function update(event = lastEvent) {
    if (!event) return;
    lastEvent = { clientX: event.clientX, clientY: event.clientY, buttons: event.buttons || 0, altKey: event.altKey, shiftKey: event.shiftKey };
    if (!bound) {
      bound = true;
      const preview = $('#texturePreview');
      preview.addEventListener('pointerleave', clear);
      preview.addEventListener('pointerup', update);
      window.addEventListener('cubebricks:texture-view-change', () => update());
      window.addEventListener('cubebricks:texture-change', () => update());
      for (const name of ['keydown', 'keyup']) window.addEventListener(name, event => {
        if (!lastEvent || !['Shift', 'Alt'].includes(event.key)) return;
        lastEvent.shiftKey = event.shiftKey; lastEvent.altKey = event.altKey;
        update();
      });
    }
    if (pending === null) pending = requestAnimationFrame(draw);
  }
  return { update, clear };
}
