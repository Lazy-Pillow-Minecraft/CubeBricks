import { PAINT_SHAPE_TOOLS } from '../editor/tool-registry.js';
import { paintSelectionAllows } from './selection-controller.js';
import { activeLayer, layerRasterCache } from '../common/core/texture-features.js';
import { eyedropperCanvas, opaqueTextureColor } from './eyedropper.js';
import {
  bindPaintCanvas,
  releasePaintCanvas,
  editablePaintSourceMatches,
  rememberEditablePaintSource
} from './canvas-layer-binding.js';
import { beginPaintGesture, pendingPaintCommit, trackPaintCommit } from './commit-order.js';
import { rememberTextureBrushEnd, textureBrushConnection } from './stroke-connection.js';
import { imageSourcePoint, imagePaintBounds, imageTiling } from '../texture/image/image-tiling.js';
import { createImageSymmetry } from '../texture/image/image-symmetry.js';

export function createTexturePaintPointerController({
  state,
  $,
  textureCanvas,
  textureCtx,
  toast,
  pushTexturePaintHistory,
  paintUvBounds,
  activePaintGradientStops,
  samplePaintGradient,
  blendRgbaPixel,
  paintToolOpacity,
  commitPaintedTextureAsset,
  queuePaintedTextureSync,
  syncPaintedTextureNow,
  clearPaintGradientSelection,
  activeTextureAsset,
  paintPointFromEvent,
  paintPointInside,
  textureUvHit,
  allTextureUvEntriesForAsset,
  applyTextureBucket,
  finishTextureBucketStroke,
  setPaintColor,
  updateToolOptions,
  clamp,
  replayTexturePaintPoints,
  drawPaintShape,
  drawPaintSegment,
  drawBrushConnection,
  finishTexturePaintDrag,
  paintCanvasForAsset,
  capturePaintStyle = () => null,
  symmetrySmear
}) {
  let texturePaintDrag = null;
  const sourcePoint = (point) =>
    state.project.formatId === 'image'
      ? imageSourcePoint(state.project, point, textureCanvas.width, textureCanvas.height)
      : point;
  function queueSmear(drag, point) {
    const from = drag.last;
    // Captured texture drags stop at its edge; leaving the pane must not
    // allocate a long path through unrelated screen coordinates.
    point = point.map((value, axis) => clamp(value, 0, (axis ? textureCanvas.height : textureCanvas.width) - 1));
    drag.last = point;
    drag.queue = drag.queue
      .then(() => symmetrySmear.segment(drag, drag.asset, from, point))
      .catch((error) => toast(error.message));
  }
  function updateTextureGradientPreview(event) {
    const preview = $('#textureGradientPreview');
    const anchor = state.paintGradientAnchor;
    if (!preview || state.mode !== 'paint' || state.tool !== 'gradient' || anchor?.surface !== 'texture') return;
    const asset = activeTextureAsset();
    let point = paintPointFromEvent(event);
    if (!asset || asset._uid !== anchor.assetUid || !paintPointInside(point)) {
      preview.hidden = true;
      return;
    }
    point = sourcePoint(point);
    const logical = [
      (point[0] * (asset.uvWidth || textureCanvas.width)) / textureCanvas.width,
      (point[1] * (asset.uvHeight || textureCanvas.height)) / textureCanvas.height
    ];
    const hit = allTextureUvEntriesForAsset(asset).find(
      (entry) =>
        entry.cube.uid === anchor.cubeUid &&
        entry.faceName === anchor.faceName &&
        logical[0] >= Math.min(entry.uv[0], entry.uv[2]) &&
        logical[0] <= Math.max(entry.uv[0], entry.uv[2]) &&
        logical[1] >= Math.min(entry.uv[1], entry.uv[3]) &&
        logical[1] <= Math.max(entry.uv[1], entry.uv[3])
    );
    const imageProject = state.project.formatId === 'image';
    if (!hit && !imageProject) {
      preview.hidden = true;
      return;
    }
    const direction = [point[0] - anchor.point[0], point[1] - anchor.point[1]];
    if (direction[0] ** 2 + direction[1] ** 2 < 1e-8) {
      preview.hidden = true;
      return;
    }
    const bounds = imageProject
      ? { minU: 0, minV: 0, maxU: textureCanvas.width, maxV: textureCanvas.height }
      : paintUvBounds(hit.cube, hit.faceName, textureCanvas);
    const projections = [
      [bounds.minU, bounds.minV],
      [bounds.maxU, bounds.minV],
      [bounds.minU, bounds.maxV],
      [bounds.maxU, bounds.maxV]
    ].map((corner) => (corner[0] - anchor.point[0]) * direction[0] + (corner[1] - anchor.point[1]) * direction[1]);
    const minimum = Math.min(...projections),
      span = Math.max(1e-8, Math.max(...projections) - minimum);
    preview.width = Math.max(1, bounds.maxU - bounds.minU);
    preview.height = Math.max(1, bounds.maxV - bounds.minV);
    preview.style.left = `${(bounds.minU / textureCanvas.width) * 100}%`;
    preview.style.top = `${(bounds.minV / textureCanvas.height) * 100}%`;
    preview.style.width = `${(preview.width / textureCanvas.width) * 100}%`;
    preview.style.height = `${(preview.height / textureCanvas.height) * 100}%`;
    const context = preview.getContext('2d');
    context.drawImage(
      textureCanvas,
      bounds.minU,
      bounds.minV,
      preview.width,
      preview.height,
      0,
      0,
      preview.width,
      preview.height
    );
    const image = context.getImageData(0, 0, preview.width, preview.height);
    const stops = activePaintGradientStops();
    for (let y = bounds.minV; y < bounds.maxV; y++)
      for (let x = bounds.minU; x < bounds.maxU; x++) {
        if (!paintSelectionAllows(state, asset._uid, x, y, textureCanvas.width, textureCanvas.height)) continue;
        const projection = (x + 0.5 - anchor.point[0]) * direction[0] + (y + 0.5 - anchor.point[1]) * direction[1];
        blendRgbaPixel(
          image.data,
          ((y - bounds.minV) * preview.width + x - bounds.minU) * 4,
          samplePaintGradient((projection - minimum) / span, stops),
          paintToolOpacity('gradient')
        );
      }
    context.putImageData(image, 0, 0);
    preview.hidden = false;
    if (imageProject) window.dispatchEvent(new Event('cubebricks:texture-view-change'));
  }
  function queueBucketAt(drag, clientX, clientY) {
    if (drag.singleClick && drag.bucketQueued) return;
    let point = paintPointFromEvent({ clientX, clientY });
    if (!paintPointInside(point)) return;
    drag.bucketQueued = true;
    point = sourcePoint(point);
    const key = drag.wholeLayer ? 'layer' : `pixel:${point[0]}:${point[1]}`;
    if (drag.seen.has(key)) return;
    drag.seen.add(key);
    const logicalPoint = [
      (point[0] * (drag.asset.uvWidth || textureCanvas.width)) / textureCanvas.width,
      (point[1] * (drag.asset.uvHeight || textureCanvas.height)) / textureCanvas.height
    ];
    const hit = drag.wholeLayer || !drag.checkFaces ? null : textureUvHit(drag.entries, logicalPoint);
    drag.queue = drag.queue
      .then(() => {
        if (drag.project === state.project && state.textureAssets.includes(drag.asset))
          return applyTextureBucket(drag.asset, point, hit, drag.history, {
            wholeLayer: drag.wholeLayer,
            scope: drag.scope
          });
      })
      .catch((error) => toast(error.message));
  }

  function queueBucketPath(drag, clientX, clientY) {
    if (drag.singleClick) return;
    if (drag.wholeLayer && drag.seen.size) return;
    const previous = drag.lastClient;
    const steps = Math.max(1, Math.min(256, Math.ceil(Math.hypot(clientX - previous[0], clientY - previous[1]) / 4)));
    for (let index = 1; index <= steps; index++) {
      const ratio = index / steps;
      queueBucketAt(drag, previous[0] + (clientX - previous[0]) * ratio, previous[1] + (clientY - previous[1]) * ratio);
    }
    drag.lastClient = [clientX, clientY];
  }
  function useTexturePaintGradient(asset, point, hit) {
    const imageProject = state.project.formatId === 'image';
    if (!imageProject && state.paintGradientMode === 'volume') {
      toast('體漸變需要在三維視圖的同一個 Cube 上選取兩點');
      return;
    }
    const anchor = state.paintGradientAnchor;
    if (!anchor || anchor.surface !== 'texture') {
      if (!hit && !imageProject) return toast('請在一個 UV 面內選擇漸變點');
      state.paintGradientAnchor = {
        surface: 'texture',
        assetUid: asset._uid,
        point,
        cubeUid: hit?.cube.uid,
        faceName: hit?.faceName
      };
      $('#textureGradientPreview').hidden = true;
      toast('選擇面漸變終點');
      return;
    }
    const candidate = allTextureUvEntriesForAsset(asset).find(
      (entry) =>
        entry.cube.uid === anchor.cubeUid &&
        entry.faceName === anchor.faceName &&
        point[0] >=
          (Math.min(entry.uv[0], entry.uv[2]) * textureCanvas.width) / (asset.uvWidth || textureCanvas.width) &&
        point[0] <=
          (Math.max(entry.uv[0], entry.uv[2]) * textureCanvas.width) / (asset.uvWidth || textureCanvas.width) &&
        point[1] >=
          (Math.min(entry.uv[1], entry.uv[3]) * textureCanvas.height) / (asset.uvHeight || textureCanvas.height) &&
        point[1] <=
          (Math.max(entry.uv[1], entry.uv[3]) * textureCanvas.height) / (asset.uvHeight || textureCanvas.height)
    );
    if (anchor.assetUid !== asset._uid || (!candidate && !imageProject)) {
      toast('面漸變的第二點必須在同一個 UV 面');
      return;
    }
    hit = candidate;
    const direction = [point[0] - anchor.point[0], point[1] - anchor.point[1]];
    const lengthSquared = direction[0] ** 2 + direction[1] ** 2;
    if (lengthSquared < 1e-8) return toast('漸變兩點距離太短');
    pushTexturePaintHistory(asset, textureCanvas);
    const bounds = imageProject
      ? { minU: 0, minV: 0, maxU: textureCanvas.width, maxV: textureCanvas.height }
      : paintUvBounds(hit.cube, hit.faceName, textureCanvas);
    const image = textureCtx.getImageData(0, 0, textureCanvas.width, textureCanvas.height);
    const stops = activePaintGradientStops();
    const projections = [
      [bounds.minU, bounds.minV],
      [bounds.maxU, bounds.minV],
      [bounds.minU, bounds.maxV],
      [bounds.maxU, bounds.maxV]
    ].map((corner) => (corner[0] - anchor.point[0]) * direction[0] + (corner[1] - anchor.point[1]) * direction[1]);
    const minProjection = Math.min(...projections),
      maxProjection = Math.max(...projections);
    const projectionSpan = Math.max(1e-8, maxProjection - minProjection);
    for (let y = bounds.minV; y < bounds.maxV; y++)
      for (let x = bounds.minU; x < bounds.maxU; x++) {
        if (!paintSelectionAllows(state, asset._uid, x, y, textureCanvas.width, textureCanvas.height)) continue;
        const projection = (x + 0.5 - anchor.point[0]) * direction[0] + (y + 0.5 - anchor.point[1]) * direction[1];
        const rgba = samplePaintGradient((projection - minProjection) / projectionSpan, stops);
        blendRgbaPixel(image.data, (y * textureCanvas.width + x) * 4, rgba, paintToolOpacity('gradient'));
      }
    textureCtx.putImageData(image, 0, 0);
    commitPaintedTextureAsset(asset, textureCanvas);
    queuePaintedTextureSync(asset, textureCanvas);
    syncPaintedTextureNow();
    clearPaintGradientSelection();
  }

  function startTexturePaintPointer(event) {
    const asset = activeTextureAsset();
    if (!asset) {
      toast('請先建立或導入一張貼圖');
      return;
    }
    const point = paintPointFromEvent(event);
    if (!paintPointInside(point)) return;
    const logicalPoint = [
      (point[0] * (asset.uvWidth || textureCanvas.width)) / textureCanvas.width,
      (point[1] * (asset.uvHeight || textureCanvas.height)) / textureCanvas.height
    ];
    const imageProject = state.project.formatId === 'image';
    const hit = imageProject ? null : textureUvHit(allTextureUvEntriesForAsset(asset), logicalPoint);
    if (state.tool === 'eyedropper') {
      const sample = sourcePoint(point);
      eyedropperCanvas(asset, { composite: event.ctrlKey, liveCanvas: textureCanvas })
        .then((canvas) => {
          const color = opaqueTextureColor(canvas, sample);
          if (color) {
            setPaintColor(color, true);
            updateToolOptions();
          }
        })
        .catch((error) => toast(error.message));
      return;
    }
    if (
      asset.animation?.enabled &&
      !activeLayer(asset) &&
      !(state.tool === 'symmetrySmear' && state.paintSymmetryAllLayers)
    ) {
      toast('當前幀沒有可編輯圖層');
      return;
    }
    const project = state.project,
      previous = pendingPaintCommit(project);
    beginPaintGesture(project);
    if (state.tool === 'symmetrySmear') {
      const drag = (texturePaintDrag = {
        pointerId: event.pointerId,
        tool: 'symmetrySmear',
        asset,
        project,
        paintStyle: capturePaintStyle('symmetrySmear'),
        historyGroup: crypto.randomUUID(),
        historyAssets: new Set(),
        touchedSurfaces: new Set(),
        last: point,
        queue: previous || Promise.resolve(),
        ready: true
      });
      $('#texturePreview').setPointerCapture(event.pointerId);
      queueSmear(drag, point);
      return;
    }
    const layer = activeLayer(asset);
    const needsCanvas = Boolean(
      previous ||
        !editablePaintSourceMatches(asset, textureCanvas, layer) ||
        asset.layers?.some(
          (entry) => entry.type !== 'group' && layerRasterCache.get(entry.uid)?.savedSource !== entry.source
        )
    );
    if (state.tool === 'gradient') {
      const apply = () => {
        if (state.project !== project || activeTextureAsset() !== asset || state.tool !== 'gradient') return;
        bindPaintCanvas(asset, textureCanvas, activeLayer(asset)?.uid);
        try {
          useTexturePaintGradient(asset, sourcePoint(point), hit);
        } finally {
          releasePaintCanvas(textureCanvas);
        }
      };
      if (previous) trackPaintCommit(project, previous.then(apply));
      else apply();
      return;
    }
    if (state.tool === 'fill') {
      const scope = imageProject ? state.paintImageBucketScope : state.paintBucketScope;
      const wholeLayer = imageProject ? scope === 'all' : ['face', 'element'].includes(scope);
      texturePaintDrag = {
        pointerId: event.pointerId,
        tool: 'fill',
        asset,
        project,
        scope,
        wholeLayer,
        checkFaces: !imageProject,
        singleClick: Boolean(capturePaintStyle('fill')?.erase),
        entries: imageProject || wholeLayer ? [] : allTextureUvEntriesForAsset(asset),
        seen: new Set(),
        queue: previous || Promise.resolve(),
        history: { group: crypto.randomUUID(), assets: new Set(), scope },
        lastClient: [event.clientX, event.clientY]
      };
      $('#texturePreview').setPointerCapture(event.pointerId);
      queueBucketAt(texturePaintDrag, event.clientX, event.clientY);
      return;
    }
    const historyGroup = crypto.randomUUID();
    const drag = (texturePaintDrag = {
      pointerId: event.pointerId,
      uid: asset._uid,
      asset,
      project,
      canvas: textureCanvas,
      context: textureCtx,
      tool: state.tool,
      paintStyle: capturePaintStyle(state.tool),
      start: point,
      last: point,
      wrapTexture: state.tool === 'brush' && asset.mode === 'tiled',
      historyGroup,
      historyAssets: new Set([asset._uid]),
      touchedSurfaces: new Set(),
      pendingPoints: [point],
      holisticStroke: true,
      ready: false,
      ended: false,
      finished: false
    });
    drag.pixelSymmetry = createImageSymmetry(project, textureCanvas.width, textureCanvas.height);
    if (imageTiling(project)) {
      const width = textureCanvas.width,
        height = textureCanvas.height;
      // Freeze the display mapping for this stroke; every footprint sample,
      // including the part across a seam, uses its own tile's inverse rotation.
      const mappingProject = { formatId: 'image', formatData: { imageEditor: { ...project.formatData.imageEditor } } };
      drag.mapPixel = (x, y) => imageSourcePoint(mappingProject, [x, y], width, height);
      drag.imageBounds = imagePaintBounds(mappingProject, width, height);
      drag.wrapTexture = false;
    }
    texturePaintDrag.rootDrag = texturePaintDrag;
    texturePaintDrag.baseSurface = texturePaintDrag;
    texturePaintDrag.touchedSurfaces.add(texturePaintDrag);
    $('#texturePreview').setPointerCapture(event.pointerId);
    const start = () => {
      if (state.project !== project || activeTextureAsset() !== asset) return;
      bindPaintCanvas(asset, textureCanvas, activeLayer(asset)?.uid);
      pushTexturePaintHistory(asset, textureCanvas, historyGroup, `core.texture.${drag.tool}`);
      drag.baseImage = PAINT_SHAPE_TOOLS.includes(drag.tool)
        ? textureCtx.getImageData(0, 0, textureCanvas.width, textureCanvas.height)
        : null;
      drag.ready = true;
      const previous = drag.tool === 'brush' && event.shiftKey && textureBrushConnection(project, asset, textureCanvas);
      if (previous) {
        const first = drag.pendingPoints.shift();
        drawBrushConnection(drag, previous, first);
        drag.last = first;
      }
      replayTexturePaintPoints(drag);
    };
    if (!needsCanvas) {
      start();
      return;
    }
    drag.readyPromise = Promise.resolve(previous)
      .then(() => (state.project === project && activeTextureAsset() === asset ? paintCanvasForAsset(asset) : null))
      .then((result) => {
        if (!result) return;
        releasePaintCanvas(result.canvas);
        if (state.project !== project || activeTextureAsset() !== asset) return;
        if (textureCanvas.width !== result.canvas.width) textureCanvas.width = result.canvas.width;
        if (textureCanvas.height !== result.canvas.height) textureCanvas.height = result.canvas.height;
        textureCtx.clearRect(0, 0, textureCanvas.width, textureCanvas.height);
        textureCtx.drawImage(result.canvas, 0, 0);
        rememberEditablePaintSource(asset, textureCanvas, activeLayer(asset));
        start();
      })
      .catch((error) => toast(error.message));
  }

  function moveTexturePaintPointer(event) {
    if (!texturePaintDrag) {
      updateTextureGradientPreview(event);
      return false;
    }
    if (texturePaintDrag.pointerId !== event.pointerId) return false;
    if (texturePaintDrag.tool === 'symmetrySmear') {
      queueSmear(texturePaintDrag, paintPointFromEvent(event));
      return true;
    }
    if (texturePaintDrag.tool === 'brush' && typeof event.getCoalescedEvents === 'function') {
      const samples = event.getCoalescedEvents();
      for (const sample of samples) {
        if (Number.isFinite(sample.clientX) && Number.isFinite(sample.clientY))
          moveTexturePaintPointer({
            clientX: sample.clientX,
            clientY: sample.clientY,
            pointerId: event.pointerId
          });
      }
      if (samples.length && samples.at(-1).clientX === event.clientX && samples.at(-1).clientY === event.clientY)
        return true;
    }
    if (texturePaintDrag.tool === 'fill') {
      queueBucketPath(texturePaintDrag, event.clientX, event.clientY);
      return true;
    }
    let point = paintPointFromEvent(event);
    const outside = !paintPointInside(point);
    if (outside && texturePaintDrag.last && !PAINT_SHAPE_TOOLS.includes(texturePaintDrag.tool)) {
      const [startX, startY] = texturePaintDrag.last;
      const dx = point[0] - startX,
        dy = point[1] - startY;
      const bounds = texturePaintDrag.imageBounds || {
        minX: 0,
        minY: 0,
        maxX: textureCanvas.width,
        maxY: textureCanvas.height
      };
      const limits = [
        dx < 0 ? (bounds.minX - startX) / dx : dx > 0 ? (bounds.maxX - 1 - startX) / dx : 1,
        dy < 0 ? (bounds.minY - startY) / dy : dy > 0 ? (bounds.maxY - 1 - startY) / dy : 1
      ];
      const ratio = clamp(Math.min(...limits), 0, 1);
      point = [
        clamp(Math.round(startX + dx * ratio), bounds.minX, bounds.maxX - 1),
        clamp(Math.round(startY + dy * ratio), bounds.minY, bounds.maxY - 1)
      ];
    }
    if (!texturePaintDrag.ready) {
      texturePaintDrag.pendingPoints.push(point);
      return true;
    }
    if (PAINT_SHAPE_TOOLS.includes(texturePaintDrag.tool)) drawPaintShape(texturePaintDrag, point);
    else drawPaintSegment(texturePaintDrag, texturePaintDrag.outside ? point : texturePaintDrag.last, point);
    texturePaintDrag.last = point;
    texturePaintDrag.outside = outside;
    return true;
  }

  function endTexturePaintPointer(event) {
    if (!texturePaintDrag || texturePaintDrag.pointerId !== event.pointerId) return false;
    const drag = texturePaintDrag;
    if (Number.isFinite(event.clientX) && Number.isFinite(event.clientY)) moveTexturePaintPointer(event);
    texturePaintDrag = null;
    const preview = $('#texturePreview');
    if (preview.hasPointerCapture?.(event.pointerId)) preview.releasePointerCapture(event.pointerId);
    drag.ended = true;
    if (drag.tool === 'symmetrySmear') {
      const work = drag.queue
        .then(() => {
          if (drag.project === state.project) finishTexturePaintDrag(drag);
        })
        .finally(() => symmetrySmear.release(drag));
      void work.catch((error) => toast(error.message));
      trackPaintCommit(drag.project, work);
      return true;
    }
    if (drag.tool === 'fill') {
      const work = drag.queue.then(() => finishTextureBucketStroke(drag.history));
      void work.catch((error) => toast(error.message));
      trackPaintCommit(drag.project, work);
      return true;
    }
    // A lost capture ends at the last received sample. Keeping that partial
    // stroke is safer than leaving the canvas and texture asset out of sync.
    const finish = () => {
      finishTexturePaintDrag(drag);
      if (drag.tool === 'brush' && drag.ready && drag.project === state.project && paintPointInside(drag.last))
        rememberTextureBrushEnd(drag.project, drag.asset, drag.last, drag.canvas);
    };
    if (drag.ready) finish();
    else if (drag.readyPromise)
      trackPaintCommit(
        drag.project,
        drag.readyPromise.then(() => {
          if (drag.ready) finish();
        })
      );
    return true;
  }

  return {
    get texturePaintDrag() {
      return texturePaintDrag;
    },
    useTexturePaintGradient,
    startTexturePaintPointer,
    moveTexturePaintPointer,
    endTexturePaintPointer
  };
}
