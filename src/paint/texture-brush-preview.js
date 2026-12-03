import { brushPixelOffsets, brushFootprintPixels, pixelBoundarySegments } from './brush-footprint.js';
import { brushPreviewFilter } from './brush-preview-filter.js';
import { textureBrushConnection } from './stroke-connection.js';
import { imageTiling, imagePointInside, imageSourcePoint, imageDisplayUv } from '../texture/image/image-tiling.js';
import { createImageSymmetry } from '../texture/image/image-symmetry.js';

export function createTextureBrushPreview({
  state,
  $,
  textureCanvas,
  uvEditorController,
  paintPointFromEvent,
  paintSetting,
  paintToolErasing,
  getAlphaCanvas = () => textureCanvas
}) {
  let pending = null,
    lastEvent = null,
    bound = false;
  function hide() {
    const cursor = $('#textureBrushCursor');
    if (cursor) {
      cursor.hidden = true;
      cursor.classList.remove('pixel-footprint');
      cursor.replaceChildren();
    }
    const preview = $('#texturePreview');
    if (preview) preview.style.cursor = '';
  }
  function clear() {
    if (pending !== null) cancelAnimationFrame(pending);
    pending = null;
    lastEvent = null;
    hide();
  }
  function draw() {
    pending = null;
    const event = lastEvent,
      cursor = $('#textureBrushCursor'),
      preview = $('#texturePreview');
    const smear = state.tool === 'symmetrySmear';
    if (
      !event ||
      state.mode !== 'paint' ||
      !['brush', 'symmetrySmear'].includes(state.tool) ||
      event.altKey ||
      event.buttons & 6 ||
      uvEditorController.textureUvDrag ||
      (!smear && state.alphaLock && paintToolErasing('brush'))
    )
      return clear();
    if (!uvEditorController.textureViewLayout) return hide();
    const point = paintPointFromEvent(event),
      asset = state.textureAssets.find((asset) => asset._uid === state.activeTextureUid);
    const bounds = preview.getBoundingClientRect(),
      image = textureCanvas.getBoundingClientRect();
    if (
      !asset ||
      !image.width ||
      !image.height ||
      !imagePointInside(state.project, point, textureCanvas.width, textureCanvas.height) ||
      event.clientX < bounds.left ||
      event.clientY < bounds.top ||
      event.clientX >= bounds.right ||
      event.clientY >= bounds.bottom
    )
      return hide();
    const filter = brushPreviewFilter(
      smear ? { ...state, alphaLock: false, paintIgnoreTransparent: false } : state,
      asset,
      textureCanvas,
      state.paintIgnoreTransparent ? getAlphaCanvas(asset) : textureCanvas
    );
    let pixels,
      path = null;
    const tiled = imageTiling(state.project),
      width = textureCanvas.width,
      height = textureCanvas.height;
    const offsetX = tiled ? width : 0,
      offsetY = tiled ? height : 0;
    const gridWidth = tiled ? width * 3 : width,
      gridHeight = tiled ? height * 3 : height;
    const sx = image.width / width,
      sy = image.height / height;
    const ox = image.left - bounds.left - preview.clientLeft,
      oy = image.top - bounds.top - preview.clientTop;
    const symmetry = createImageSymmetry(state.project, width, height);
    const offsets = brushPixelOffsets(paintSetting('brush').size, state.paintBrushShape, state.paintBrushAa);
    try {
      if (symmetry) {
        pixels = new Set();
        for (const [dx, dy] of offsets) {
          const source = imageSourcePoint(state.project, [point[0] + dx, point[1] + dy], width, height);
          if (!source) continue;
          for (const [x, y] of symmetry(...source)) if (filter.allows(x, y)) pixels.add(y * width + x);
        }
        const edges = pixelBoundarySegments(pixels, width),
          limit = tiled ? 1 : 0;
        path = '';
        for (let row = -limit; row <= limit; row++)
          for (let column = -limit; column <= limit; column++) {
            path += edges
              .map(([a, b]) => {
                a = imageDisplayUv(state.project, a, width, height, [column, row]);
                b = imageDisplayUv(state.project, b, width, height, [column, row]);
                return `M${ox + a[0] * sx},${oy + a[1] * sy}L${ox + b[0] * sx},${oy + b[1] * sy}`;
              })
              .join('');
          }
      } else
        pixels = brushFootprintPixels(
          [point[0] + offsetX, point[1] + offsetY],
          offsets,
          tiled
            ? {
                width: gridWidth,
                height: gridHeight,
                allows(x, y) {
                  const mapped = imageSourcePoint(state.project, [x - offsetX, y - offsetY], width, height);
                  return mapped && filter.allows(...mapped);
                }
              }
            : { width, height, wrap: asset.mode === 'tiled', allows: filter.allows }
        );
    } finally {
      filter.release();
    }
    path ??= pixelBoundarySegments(pixels, gridWidth)
      .map(
        ([a, b]) =>
          `M${ox + (a[0] - offsetX) * sx},${oy + (a[1] - offsetY) * sy}L${ox + (b[0] - offsetX) * sx},${oy + (b[1] - offsetY) * sy}`
      )
      .join('');
    const previous =
      !smear && event.shiftKey && !(event.buttons & 1) && textureBrushConnection(state.project, asset, textureCanvas);
    if (previous && (previous[0] !== point[0] || previous[1] !== point[1]))
      path += `M${ox + (previous[0] + 0.5) * sx},${oy + (previous[1] + 0.5) * sy}L${ox + (point[0] + 0.5) * sx},${oy + (point[1] + 0.5) * sy}`;
    cursor.classList.add('pixel-footprint');
    cursor.style.left = cursor.style.top = '0px';
    cursor.style.width = cursor.style.height = '100%';
    if (!cursor.firstElementChild)
      cursor.innerHTML =
        '<svg width="100%" height="100%" aria-hidden="true"><path fill="none" stroke="white" stroke-width="2" vector-effect="non-scaling-stroke" /></svg>';
    const outline = cursor.firstElementChild.firstElementChild;
    if (outline.getAttribute('d') !== path) outline.setAttribute('d', path);
    cursor.hidden = !path;
    preview.style.cursor = 'crosshair';
  }
  function update(event = lastEvent) {
    if (!event) return;
    lastEvent = {
      clientX: event.clientX,
      clientY: event.clientY,
      buttons: event.buttons || 0,
      altKey: event.altKey,
      shiftKey: event.shiftKey
    };
    if (!bound) {
      bound = true;
      const preview = $('#texturePreview');
      preview.addEventListener('pointerleave', clear);
      preview.addEventListener('pointerup', update);
      window.addEventListener('cubebricks:texture-view-change', () => update());
      window.addEventListener('cubebricks:texture-change', () => update());
      for (const name of ['keydown', 'keyup'])
        window.addEventListener(name, (event) => {
          if (!lastEvent || !['Shift', 'Alt'].includes(event.key)) return;
          lastEvent.shiftKey = event.shiftKey;
          lastEvent.altKey = event.altKey;
          update();
        });
    }
    if (pending === null) pending = requestAnimationFrame(draw);
  }
  return { update, clear };
}
