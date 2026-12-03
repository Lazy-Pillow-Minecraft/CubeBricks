import { createBlockbenchFaceUvSlots, getBlockbenchBoxUv, isCubeFaceCulled } from '../common/core/geometry-utils.js';
import { activeLayer, compositeLayers, layerRasterCache } from '../common/core/texture-features.js';
import { requireOperation } from '../common/core/operation-registry.js';
import { PAINT_TOOLS, PAINT_SHAPE_TOOLS } from '../editor/tool-registry.js';
import { paintSelectionAllows } from './selection-controller.js';
import {
  bindPaintCanvas,
  boundPaintLayer,
  editablePaintSourceMatches,
  releasePaintCanvas,
  rememberEditablePaintSource
} from './canvas-layer-binding.js';
import { historyImageFingerprint, noteCanvasHistoryImage } from '../project/history-fingerprint.js';
import { rememberDecodedRaster } from '../utils/image/raster-cache.js';
import { rememberPaintHistoryRegion } from '../texture/save/source-snapshot.js';
import { performanceMonitor } from '../utils/performance-monitor.js';
import {
  createPaintAlphaSnapshot,
  paintSnapshotAlpha,
  preservePaintAlpha,
  releasePaintAlphaSnapshot
} from './alpha-snapshot.js';
import { brushPixelOffsets } from './brush-footprint.js';
import { imagePointInside } from '../texture/image/image-tiling.js';
import { createTextureBrushPreview } from './texture-brush-preview.js';
import { brushDepthPixels } from './brush-depth.js';
import { createBrushLinePainter } from './brush-line-controller.js';

export function createPaintStrokeController({
  state,
  $,
  $$,
  textureCanvas,
  textureCtx,
  uvEditorController,
  clientToTextureUv,
  clamp,
  isFaceTiled,
  faceUvWorldPoint,
  paintSetting,
  paintToolErasing,
  paintToolOpacity,
  PAINT_FACE_EDGES,
  CUBE_FACE_NAMES,
  textureAtlasReferences,
  effectiveFaceTextureReference,
  textureAssetForReference,
  getTextureAtlasEntries,
  paintCanvasForAsset,
  syncRendererTextureAsset,
  scheduleSceneRender,
  updateTexturePreviewFrame,
  noteJournalOperation,
  markDirty,
  toast,
  renderScene,
  invalidateAllRenderGeometry,
  animationRasterCache,
  livePaintTextureSources
}) {
  const brushPreview = createTextureBrushPreview({
    state,
    $,
    textureCanvas,
    uvEditorController,
    paintPointFromEvent,
    paintSetting,
    paintToolErasing,
    getAlphaCanvas: (asset) =>
      animationRasterCache?.get(asset._uid)?.canvas || (asset.layers?.length ? compositeLayers(asset) : textureCanvas)
  });
  const drawBrushConnection = createBrushLinePainter({
    capturePaintStyle,
    touchScenePaintSurface,
    drawPaintPixel,
    paintBrushDepthStamp,
    flushPaintStroke
  });
  const PAINT_FACE_LAYOUTS = Object.freeze({
    south: [7, 6, 4, 5],
    north: [2, 3, 1, 0],
    east: [6, 2, 5, 1],
    west: [3, 7, 0, 4],
    up: [3, 2, 7, 6],
    down: [4, 5, 0, 1]
  });
  let texturePaintSyncQueued = false;
  let texturePaintSyncFrame = null;
  const texturePaintSyncTargets = new Map();

  function capturePaintStyle(tool) {
    return {
      color: state.paintColor,
      size: paintSetting(tool).size,
      opacity: paintToolOpacity(tool),
      erase: paintToolErasing(tool),
      alphaLock: state.alphaLock,
      ignoreTransparent: state.paintIgnoreTransparent,
      shape: state.paintBrushShape,
      aa: state.paintBrushAa,
      depth: state.paintBrushDepth,
      filled: state.paintShapeFilled,
      allLayers: state.paintSymmetryAllLayers,
      includeTransparent: state.paintSymmetryIncludeTransparent
    };
  }
  let cachedPaintColor = null;
  let cachedPaintColorBytes = null;

  function paintBrushOffsets(size, shape = state.paintBrushShape, antialias = state.paintBrushAa) {
    return brushPixelOffsets(size, shape, antialias);
  }

  function paintPointFromEvent(event) {
    const point = clientToTextureUv(event.clientX, event.clientY);
    const asset = state.textureAssets.find((item) => item._uid === state.activeTextureUid);
    return [
      Math.floor((point[0] * textureCanvas.width) / Math.max(1, asset?.uvWidth || textureCanvas.width)),
      Math.floor((point[1] * textureCanvas.height) / Math.max(1, asset?.uvHeight || textureCanvas.height))
    ];
  }

  function paintPointInside(point) {
    if (state.project.formatId === 'image')
      return imagePointInside(state.project, point, textureCanvas.width, textureCanvas.height);
    return point[0] >= 0 && point[1] >= 0 && point[0] < textureCanvas.width && point[1] < textureCanvas.height;
  }

  function faceUvPixelSlots(cube, faceName) {
    const face = cube?.faces?.[faceName] || {};
    if (isFaceTiled(face)) return null;
    const rectangle = Array.isArray(face.uv) && face.uv.length >= 4 ? face.uv : getBlockbenchBoxUv(cube, faceName);
    if (!rectangle) return null;
    const asset = textureAssetForReference(face.texture);
    const entry = getTextureAtlasEntries().find((item) => item.uid === asset?._uid);
    const width = asset?._uid === state.activeTextureUid ? textureCanvas.width : entry?.width;
    const height = asset?._uid === state.activeTextureUid ? textureCanvas.height : entry?.height;
    const scaleU = (width || asset?.uvWidth || 1) / Math.max(1, asset?.uvWidth || width || 1);
    const scaleV = (height || asset?.uvHeight || 1) / Math.max(1, asset?.uvHeight || height || 1);
    return createBlockbenchFaceUvSlots(
      rectangle.map((value, index) => value * (index % 2 ? scaleV : scaleU)),
      face.rotation || 0
    );
  }

  function paintFaceDepthNeighbors(hit, target) {
    const sourcePoints = hit.facePoints;
    const sourceLayout = PAINT_FACE_LAYOUTS[target.faceName];
    const sourceSlots = faceUvPixelSlots(target.cube, target.faceName);
    if (sourcePoints?.length !== 4 || !sourceLayout || !sourceSlots) return [];
    const extent = Math.max(
      1,
      ...[0, 1, 2].map(
        (axis) =>
          Math.max(...sourcePoints.map((point) => point[axis])) - Math.min(...sourcePoints.map((point) => point[axis]))
      )
    );
    const neighbors = [];
    for (const [sourceFirst, sourceSecond] of PAINT_FACE_EDGES) {
      const worldStart = sourcePoints[sourceFirst],
        worldEnd = sourcePoints[sourceSecond];
      const cornerStart = sourceLayout[sourceFirst],
        cornerEnd = sourceLayout[sourceSecond];
      for (const [candidateName, candidateLayout] of Object.entries(PAINT_FACE_LAYOUTS)) {
        if (candidateName === target.faceName) continue;
        const candidateSlots = faceUvPixelSlots(target.cube, candidateName);
        if (!candidateSlots) continue;
        const pair = PAINT_FACE_EDGES.find(
          ([first, second]) =>
            (candidateLayout[first] === cornerStart && candidateLayout[second] === cornerEnd) ||
            (candidateLayout[first] === cornerEnd && candidateLayout[second] === cornerStart)
        );
        if (!pair) continue;
        const [candidateFirst, candidateSecond] = pair;
        const forward = candidateLayout[candidateFirst] === cornerStart;
        const targetStart = candidateSlots[forward ? candidateFirst : candidateSecond];
        const targetEnd = candidateSlots[forward ? candidateSecond : candidateFirst];
        const targetCenter = candidateSlots.reduce(
          (sum, point) => [sum[0] + point[0] / 4, sum[1] + point[1] / 4],
          [0, 0]
        );
        const targetMidpoint = [(targetStart[0] + targetEnd[0]) / 2, (targetStart[1] + targetEnd[1]) / 2];
        const inwardRaw = [targetCenter[0] - targetMidpoint[0], targetCenter[1] - targetMidpoint[1]];
        const inwardLength = Math.hypot(...inwardRaw) || 1;
        const sourceStart = sourceSlots[sourceFirst],
          sourceEnd = sourceSlots[sourceSecond];
        const sourceCenter = sourceSlots.reduce((sum, point) => [sum[0] + point[0] / 4, sum[1] + point[1] / 4], [0, 0]);
        const sourceMidpoint = [(sourceStart[0] + sourceEnd[0]) / 2, (sourceStart[1] + sourceEnd[1]) / 2];
        const sourceInwardRaw = [sourceCenter[0] - sourceMidpoint[0], sourceCenter[1] - sourceMidpoint[1]];
        const sourceInwardLength = Math.hypot(...sourceInwardRaw) || 1;
        const midpointWorld = worldStart.map((value, axis) => (value + worldEnd[axis]) / 2);
        const inwardWorld = faceUvWorldPoint(target.cube, target.faceName, sourcePoints, [
          sourceMidpoint[0] + sourceInwardRaw[0] / sourceInwardLength,
          sourceMidpoint[1] + sourceInwardRaw[1] / sourceInwardLength
        ]);
        neighbors.push({
          faceName: candidateName,
          sourceFacePoints: sourcePoints,
          sourceStart,
          sourceEnd,
          worldStart,
          worldEnd,
          worldPixelDepth: inwardWorld
            ? Math.max(1e-7, Math.hypot(...inwardWorld.map((value, axis) => value - midpointWorld[axis])))
            : extent * 1e-4,
          targetStart,
          targetEnd,
          inward: inwardRaw.map((value) => value / inwardLength)
        });
        break;
      }
    }
    return neighbors;
  }

  const STROKE_TILE_SIZE = 64;

  function prepareHolisticPaintSurface(surface, x, y) {
    const base = surface?.baseSurface || surface;
    if (!base?.canvas || !base.context) return null;
    if (
      !base.strokeTiles ||
      base.strokeTileWidth !== base.canvas.width ||
      base.strokeTileHeight !== base.canvas.height
    ) {
      base.strokeTiles = new Map();
      base.strokeDirtyTiles = new Set();
      base.strokeAppliedTiles = new Set();
      base.strokeTileWidth = base.canvas.width;
      base.strokeTileHeight = base.canvas.height;
      base.strokeDirty = null;
      base.strokeAppliedBounds = null;
    }
    const tileX = Math.floor(x / STROKE_TILE_SIZE) * STROKE_TILE_SIZE;
    const tileY = Math.floor(y / STROKE_TILE_SIZE) * STROKE_TILE_SIZE;
    const key = `${tileX}:${tileY}`;
    let tile = base.strokeTiles.get(key);
    if (!tile) {
      const width = Math.min(STROKE_TILE_SIZE, base.canvas.width - tileX);
      const height = Math.min(STROKE_TILE_SIZE, base.canvas.height - tileY);
      const image = base.context.getImageData(tileX, tileY, width, height);
      tile = {
        x: tileX,
        y: tileY,
        width,
        height,
        image,
        original: new Uint8ClampedArray(image.data),
        coverage: new Uint8Array(width * height),
        dirty: null,
        applied: false
      };
      base.strokeTiles.set(key, tile);
    }
    return { base, tile };
  }

  function extendPaintDirtyRect(surface, x, y) {
    const dirty = surface.strokeDirty;
    if (!dirty) surface.strokeDirty = { minX: x, minY: y, maxX: x, maxY: y };
    else {
      dirty.minX = Math.min(dirty.minX, x);
      dirty.minY = Math.min(dirty.minY, y);
      dirty.maxX = Math.max(dirty.maxX, x);
      dirty.maxY = Math.max(dirty.maxY, y);
    }
  }

  function extendCanvasPendingDirty(canvas, x, y) {
    const dirty = canvas.pendingSyncDirty;
    if (!dirty) canvas.pendingSyncDirty = { minX: x, minY: y, maxX: x, maxY: y };
    else {
      dirty.minX = Math.min(dirty.minX, x);
      dirty.minY = Math.min(dirty.minY, y);
      dirty.maxX = Math.max(dirty.maxX, x);
      dirty.maxY = Math.max(dirty.maxY, y);
    }
  }

  function flushHolisticPaintSurface(surface) {
    const base = surface?.baseSurface || surface;
    const dirty = base?.strokeDirty;
    if (!base?.strokeTiles || !dirty) return false;
    for (const tile of base.strokeDirtyTiles) {
      const region = tile.dirty;
      if (!region) continue;
      preservePaintAlpha(base.canvas, {
        x: tile.x + region.minX,
        y: tile.y + region.minY,
        width: region.maxX - region.minX + 1,
        height: region.maxY - region.minY + 1
      });
      base.context.putImageData(
        tile.image,
        tile.x,
        tile.y,
        region.minX,
        region.minY,
        region.maxX - region.minX + 1,
        region.maxY - region.minY + 1
      );
      tile.dirty = null;
      tile.applied = true;
      base.strokeAppliedTiles.add(tile);
    }
    base.strokeDirtyTiles.clear();
    const pending = base.canvas.pendingSyncDirty;
    if (pending) {
      pending.minX = Math.min(pending.minX, dirty.minX);
      pending.minY = Math.min(pending.minY, dirty.minY);
      pending.maxX = Math.max(pending.maxX, dirty.maxX);
      pending.maxY = Math.max(pending.maxY, dirty.maxY);
    } else base.canvas.pendingSyncDirty = { ...dirty };
    const applied = base.strokeAppliedBounds;
    if (applied) {
      applied.minX = Math.min(applied.minX, dirty.minX);
      applied.minY = Math.min(applied.minY, dirty.minY);
      applied.maxX = Math.max(applied.maxX, dirty.maxX);
      applied.maxY = Math.max(applied.maxY, dirty.maxY);
    } else base.strokeAppliedBounds = { ...dirty };
    base.strokeDirty = null;
    return true;
  }

  function compositeHolisticPaintPixel(surface, x, y, coverage, tool, opacity) {
    const prepared = prepareHolisticPaintSurface(surface, x, y);
    if (!prepared) return false;
    const { base, tile } = prepared;
    const localX = x - tile.x,
      localY = y - tile.y;
    const pixel = localY * tile.width + localX;
    const offset = pixel * 4;
    const source = tile.original;
    const style = surface.rootDrag?.paintStyle;
    const erase = style?.erase ?? paintToolErasing(tool),
      alphaLock = style?.alphaLock ?? state.alphaLock;
    if ((style?.ignoreTransparent ?? state.paintIgnoreTransparent) && !paintCompositeVisibleAtStart(surface, x, y))
      return true;
    if (erase && alphaLock) return true;
    const coverageByte = Math.round(clamp(coverage, 0, 1) * 255);
    if (coverageByte <= tile.coverage[pixel]) return true;
    tile.coverage[pixel] = coverageByte;
    const blend = (opacity * coverageByte) / 255;
    const output = tile.image.data;
    const sourceAlpha = source[offset + 3] / 255;
    if (erase) {
      output[offset] = source[offset];
      output[offset + 1] = source[offset + 1];
      output[offset + 2] = source[offset + 2];
      output[offset + 3] = Math.round(source[offset + 3] * (1 - blend));
    } else if (alphaLock) {
      const color = paintColorBytes(style?.color);
      for (let channel = 0; channel < 3; channel++)
        output[offset + channel] = Math.round(source[offset + channel] * (1 - blend) + color[channel] * blend);
      output[offset + 3] = source[offset + 3];
    } else {
      const color = paintColorBytes(style?.color);
      const outputAlpha = blend + sourceAlpha * (1 - blend);
      for (let channel = 0; channel < 3; channel++)
        output[offset + channel] =
          outputAlpha <= 0
            ? 0
            : Math.round((color[channel] * blend + source[offset + channel] * sourceAlpha * (1 - blend)) / outputAlpha);
      output[offset + 3] = Math.round(outputAlpha * 255);
    }
    const tileDirty = tile.dirty;
    if (!tileDirty) tile.dirty = { minX: localX, minY: localY, maxX: localX, maxY: localY };
    else {
      tileDirty.minX = Math.min(tileDirty.minX, localX);
      tileDirty.minY = Math.min(tileDirty.minY, localY);
      tileDirty.maxX = Math.max(tileDirty.maxX, localX);
      tileDirty.maxY = Math.max(tileDirty.maxY, localY);
    }
    base.strokeDirtyTiles.add(tile);
    extendPaintDirtyRect(base, x, y);
    return true;
  }

  function paintCompositeVisibleAtStart(surface, x, y) {
    const root = surface.rootDrag || surface;
    const snapshot = (root.paintHitAlphaSnapshots ||= new Map());
    let cached = snapshot.get(surface.asset?._uid);
    if (!cached) {
      const raster =
        animationRasterCache?.get(surface.asset?._uid)?.canvas ||
        (surface.asset?.layers?.length ? compositeLayers(surface.asset) : surface.canvas);
      if (!raster) return true;
      cached = createPaintAlphaSnapshot(raster);
      snapshot.set(surface.asset._uid, cached);
    }
    const width = cached.canvas.width,
      height = cached.canvas.height;
    if (x < 0 || y < 0 || x >= width || y >= height) return false;
    return paintSnapshotAlpha(cached, x, y) !== 0;
  }

  function drawPaintPixel(surface, x, y, coverage, tool, opacity) {
    if (surface?.mapPixel) {
      const mapped = surface.mapPixel(x, y);
      if (!mapped) return;
      [x, y] = mapped;
    }
    if (surface?.pixelSymmetry) {
      for (const [px, py] of surface.pixelSymmetry(x, y))
        drawPaintSourcePixel(surface, px, py, coverage, tool, opacity);
    } else drawPaintSourcePixel(surface, x, y, coverage, tool, opacity);
  }

  function drawPaintSourcePixel(surface, x, y, coverage, tool, opacity) {
    if (surface?.tiledFaceBounds || surface?.wrapTexture) {
      const bounds = surface.tiledFaceBounds;
      if (!surface.wrapTexture && (x < bounds.minU || y < bounds.minV || x >= bounds.maxU || y >= bounds.maxV)) return;
      x = ((x % surface.canvas.width) + surface.canvas.width) % surface.canvas.width;
      y = ((y % surface.canvas.height) + surface.canvas.height) % surface.canvas.height;
    }
    if (
      !surface?.canvas ||
      !surface.context ||
      x < 0 ||
      y < 0 ||
      x >= surface.canvas.width ||
      y >= surface.canvas.height
    )
      return;
    if (!paintSelectionAllows(state, surface.asset?._uid, x, y, surface.canvas.width, surface.canvas.height)) return;
    if (surface.rootDrag?.holisticStroke && compositeHolisticPaintPixel(surface, x, y, coverage, tool, opacity)) return;
    const context = surface.context;
    if (paintToolErasing(tool) && state.alphaLock) return;
    if (state.paintIgnoreTransparent && !paintCompositeVisibleAtStart(surface, x, y)) return;
    context.globalAlpha = opacity * coverage;
    context.globalCompositeOperation = paintToolErasing(tool)
      ? 'destination-out'
      : state.alphaLock
        ? 'source-atop'
        : 'source-over';
    context.fillStyle = state.paintColor;
    context.fillRect(x, y, 1, 1);
    extendCanvasPendingDirty(surface.canvas, x, y);
  }

  function touchScenePaintSurface(surface) {
    const root = surface?.rootDrag;
    if (!root) return;
    root.touchedSurfaces.add(surface.baseSurface || surface);
    if (root.historyAssets.has(surface.asset._uid)) return;
    root.historyAssets.add(surface.asset._uid);
    pushTexturePaintHistory(
      surface.asset,
      surface.canvas,
      root.historyGroup,
      root.tool === 'symmetrySmear' ? 'core.texture.symmetry-smear' : root.tool ? `core.texture.${root.tool}` : null
    );
  }

  function paintBrushDepthStamp(drag, centerX, centerY, offsets, opacity) {
    const depth = clamp(Math.round(Number(drag.rootDrag?.paintStyle?.depth ?? state.paintBrushDepth)) || 0, 0, 32);
    if (!depth || drag.tool !== 'brush' || !drag.paintFace?.cube || !drag.depthEdges?.length) return;
    for (const edge of drag.depthEdges) {
      const surface = edge.surface;
      if (!surface) continue;
      let touched = false;
      for (const [targetX, targetY, coverage] of brushDepthPixels(centerX, centerY, offsets, edge, depth)) {
        if (!touched) {
          touchScenePaintSurface(surface);
          touched = true;
        }
        drawPaintPixel(surface, targetX, targetY, coverage, drag.tool, opacity);
      }
    }
  }

  function updateTextureBrushCursor(event) {
    if (state.mode === 'paint' && ['brush', 'symmetrySmear'].includes(state.tool)) return brushPreview.update(event);
    brushPreview.clear();
    const cursor = $('#textureBrushCursor');
    const preview = $('#texturePreview');
    const paintTool = state.mode === 'paint' && PAINT_TOOLS.includes(state.tool);
    if (!paintTool || !event || !uvEditorController.textureViewLayout) {
      cursor.hidden = true;
      preview.style.cursor = '';
      return;
    }
    const point = clientToTextureUv(event.clientX, event.clientY);
    if (point[0] < 0 || point[1] < 0 || point[0] >= textureCanvas.width || point[1] >= textureCanvas.height) {
      cursor.hidden = true;
      preview.style.cursor = '';
      return;
    }
    const previewRect = preview.getBoundingClientRect();
    const diameter = ['eyedropper', 'fill'].includes(state.tool)
      ? 7
      : Math.max(3, paintSetting().size * uvEditorController.textureViewLayout.scale);
    cursor.style.left = `${event.clientX - previewRect.left}px`;
    cursor.style.top = `${event.clientY - previewRect.top}px`;
    cursor.style.width = `${diameter}px`;
    cursor.style.height = `${diameter}px`;
    cursor.classList.toggle('eraser', paintToolErasing());
    cursor.classList.toggle('square', state.tool === 'brush' && state.paintBrushShape === 'square');
    cursor.hidden = false;
    preview.style.cursor = 'crosshair';
  }

  function syncPaintedTextureNow(renderInFrame = false) {
    if (texturePaintSyncFrame !== null) cancelAnimationFrame(texturePaintSyncFrame);
    texturePaintSyncFrame = null;
    texturePaintSyncQueued = false;
    const targets = [...texturePaintSyncTargets.values()];
    texturePaintSyncTargets.clear();
    if (!targets.length) return;
    targets.forEach((target) => {
      if (!state.textureAssets || state.textureAssets.includes(target.asset))
        syncRendererTextureAsset(target.asset, target.canvas, false, target.dirty);
    });
    // renderScene refreshes the UV preview after the main viewport. Rendering
    // the preview here blocks the first visible model update of a live stroke.
    if (renderInFrame) renderScene();
    else scheduleSceneRender();
  }

  function discardPaintedTextureSync(assets) {
    for (const asset of assets) texturePaintSyncTargets.delete(typeof asset === 'string' ? asset : asset?._uid);
    if (!texturePaintSyncTargets.size) {
      if (texturePaintSyncFrame !== null) cancelAnimationFrame(texturePaintSyncFrame);
      texturePaintSyncFrame = null;
      texturePaintSyncQueued = false;
    }
  }

  function queuePaintedTextureSync(asset, canvas) {
    const pending = canvas?.pendingSyncDirty;
    const dirty = pending
      ? {
          x: pending.minX,
          y: pending.minY,
          width: pending.maxX - pending.minX + 1,
          height: pending.maxY - pending.minY + 1
        }
      : null;
    if (pending) canvas.pendingSyncDirty = null;
    const previous = texturePaintSyncTargets.get(asset._uid);
    const combined =
      previous && dirty
        ? {
            x: Math.min(previous.dirty?.x ?? dirty.x, dirty.x),
            y: Math.min(previous.dirty?.y ?? dirty.y, dirty.y),
            width: 0,
            height: 0
          }
        : dirty;
    if (combined && previous?.dirty) {
      combined.width = Math.max(previous.dirty.x + previous.dirty.width, dirty.x + dirty.width) - combined.x;
      combined.height = Math.max(previous.dirty.y + previous.dirty.height, dirty.y + dirty.height) - combined.y;
    }
    texturePaintSyncTargets.set(asset._uid, {
      asset,
      canvas,
      dirty: previous && (!previous.dirty || !dirty) ? null : combined
    });
    if (texturePaintSyncQueued) return;
    texturePaintSyncQueued = true;
    if (typeof requestAnimationFrame !== 'function') {
      queueMicrotask(() => {
        if (texturePaintSyncQueued) syncPaintedTextureNow();
      });
      return;
    }
    // Several pointer samples can arrive before one visible frame. Composite
    // their union once, then draw the model in that same frame so the brush
    // remains live without uploading the same atlas repeatedly.
    texturePaintSyncFrame = requestAnimationFrame(() => {
      texturePaintSyncFrame = null;
      if (texturePaintSyncQueued) syncPaintedTextureNow(true);
    });
  }

  function drawPaintSegment(drag, from, to, sync = true) {
    const { canvas, context, asset, tool } = drag;
    const style = drag.rootDrag?.paintStyle;
    const size = clamp(Math.round(style?.size ?? paintSetting(tool).size) || 1, 1, 64);
    const opacity = style?.opacity ?? paintToolOpacity(tool);
    const sourceOffsets = paintBrushOffsets(
      size,
      tool === 'brush' ? (style?.shape ?? state.paintBrushShape) : 'square',
      tool === 'brush' && (style?.aa ?? state.paintBrushAa)
    );
    const mapping = drag.brushMapping;
    const offsets = mapping ? mapping.offsets(sourceOffsets) : sourceOffsets;
    const dx = to[0] - from[0],
      dy = to[1] - from[1];
    const steps = Math.max(1, Math.max(Math.abs(dx), Math.abs(dy)));
    touchScenePaintSurface(drag);
    context.save();
    context.imageSmoothingEnabled = false;
    for (let step = 0; step <= steps; step++) {
      const ratio = step / steps;
      const sourceX = Math.round(from[0] + dx * ratio),
        sourceY = Math.round(from[1] + dy * ratio);
      const center = mapping?.point(sourceX, sourceY);
      const centerX = center ? center[0] : sourceX,
        centerY = center ? center[1] : sourceY;
      for (const [offsetX, offsetY, coverage] of offsets) {
        const x = centerX + offsetX,
          y = centerY + offsetY;
        const clip = drag.tiledFaceBounds || drag.clip;
        const insideClip =
          drag.wrapTexture || !clip || (x >= clip.minU && y >= clip.minV && x < clip.maxU && y < clip.maxV);
        if (
          insideClip &&
          (drag.mapPixel ||
            drag.tiledFaceBounds ||
            drag.wrapTexture ||
            (x >= 0 && y >= 0 && x < canvas.width && y < canvas.height))
        ) {
          drawPaintPixel(drag, x, y, coverage, tool, opacity);
        }
      }
      paintBrushDepthStamp(drag, centerX, centerY, offsets, opacity);
    }
    context.restore();
    flushPaintStroke(drag, sync);
  }

  function flushPaintStroke(drag, sync) {
    const { canvas, asset } = drag;
    const changed = flushHolisticPaintSurface(drag);
    const depthSurfaces = new Set((drag.depthEdges || []).map((edge) => edge.surface).filter(Boolean));
    const changedDepth = [...depthSurfaces].filter((surface) => flushHolisticPaintSurface(surface));
    if (sync && (changed || !drag.rootDrag?.holisticStroke)) queuePaintedTextureSync(asset, canvas);
    if (sync) {
      for (const surface of changedDepth) {
        if (drag.rootDrag?.historyAssets.has(surface.asset._uid))
          queuePaintedTextureSync(surface.asset, surface.canvas);
      }
    }
  }

  function drawScreenPaintPixel(surface, x, y, coverage) {
    const clip = surface.tiledFaceBounds || surface.clip;
    if (clip && (x < clip.minU || y < clip.minV || x >= clip.maxU || y >= clip.maxV)) return;
    touchScenePaintSurface(surface);
    drawPaintPixel(
      surface,
      x,
      y,
      coverage,
      surface.tool,
      surface.rootDrag?.paintStyle?.opacity ?? paintToolOpacity(surface.tool)
    );
  }

  function flushScreenPaintSurface(surface) {
    if (flushHolisticPaintSurface(surface)) queuePaintedTextureSync(surface.asset, surface.canvas);
  }

  function resetScreenPaintPreview(root) {
    for (const surface of root.touchedSurfaces) {
      const dirty = surface.strokeAppliedBounds;
      if (!surface.strokeTiles || !dirty) continue;
      for (const tile of surface.strokeAppliedTiles) {
        tile.image.data.set(tile.original);
        tile.coverage.fill(0);
        tile.dirty = null;
        tile.applied = false;
        preservePaintAlpha(surface.canvas, tile);
        surface.context.putImageData(tile.image, tile.x, tile.y);
      }
      surface.strokeDirty = null;
      surface.strokeDirtyTiles.clear();
      surface.strokeAppliedTiles.clear();
      surface.strokeAppliedBounds = null;
      surface.canvas.pendingSyncDirty = { ...dirty };
      queuePaintedTextureSync(surface.asset, surface.canvas);
    }
  }

  function drawPaintShape(drag, to, restoreBase = true) {
    if (!drag?.baseImage || !drag.start || !PAINT_SHAPE_TOOLS.includes(drag.tool)) return;
    if (restoreBase) {
      drag.context.putImageData(drag.baseImage, 0, 0);
      const base = drag.baseSurface || drag;
      base.strokeTiles = null;
    }
    const [startX, startY] = drag.start;
    const [endX, endY] = to;
    if (state.paintShapeFilled && (drag.tool === 'rectangle' || drag.tool === 'ellipse')) {
      const clip = drag.imageBounds
        ? {
            minU: drag.imageBounds.minX,
            minV: drag.imageBounds.minY,
            maxU: drag.imageBounds.maxX,
            maxV: drag.imageBounds.maxY
          }
        : drag.tiledFaceBounds || {
            minU: Math.max(0, drag.clip?.minU ?? 0),
            minV: Math.max(0, drag.clip?.minV ?? 0),
            maxU: Math.min(drag.canvas.width, drag.clip?.maxU ?? drag.canvas.width),
            maxV: Math.min(drag.canvas.height, drag.clip?.maxV ?? drag.canvas.height)
          };
      const minX = Math.max(Math.floor(Math.min(startX, endX)), clip.minU);
      const maxX = Math.min(Math.ceil(Math.max(startX, endX)), clip.maxU - 1);
      const minY = Math.max(Math.floor(Math.min(startY, endY)), clip.minV);
      const maxY = Math.min(Math.ceil(Math.max(startY, endY)), clip.maxV - 1);
      const centerX = (startX + endX) / 2,
        centerY = (startY + endY) / 2;
      const radiusX = Math.max(0.5, Math.abs(endX - startX) / 2);
      const radiusY = Math.max(0.5, Math.abs(endY - startY) / 2);
      touchScenePaintSurface(drag);
      drag.context.save();
      for (let y = minY; y <= maxY; y++)
        for (let x = minX; x <= maxX; x++) {
          if (drag.tool === 'ellipse' && ((x - centerX) / radiusX) ** 2 + ((y - centerY) / radiusY) ** 2 > 1) continue;
          drawPaintPixel(drag, x, y, 1, drag.tool, paintToolOpacity(drag.tool));
        }
      drag.context.restore();
      flushHolisticPaintSurface(drag);
    }
    if (drag.tool === 'line') drawPaintSegment(drag, drag.start, to, false);
    else if (drag.tool === 'rectangle') {
      const corners = [
        [startX, startY],
        [endX, startY],
        [endX, endY],
        [startX, endY],
        [startX, startY]
      ];
      for (let index = 0; index < corners.length - 1; index++)
        drawPaintSegment(drag, corners[index], corners[index + 1], false);
    } else {
      const center = [(startX + endX) / 2, (startY + endY) / 2];
      const radius = [Math.abs(endX - startX) / 2, Math.abs(endY - startY) / 2];
      const steps = Math.max(16, Math.ceil(Math.PI * Math.max(radius[0], radius[1]) * 2));
      let previous = [Math.round(center[0] + radius[0]), Math.round(center[1])];
      for (let index = 1; index <= steps; index++) {
        const angle = (index / steps) * Math.PI * 2;
        const next = [
          Math.round(center[0] + Math.cos(angle) * radius[0]),
          Math.round(center[1] + Math.sin(angle) * radius[1])
        ];
        drawPaintSegment(drag, previous, next, false);
        previous = next;
      }
    }
    // Shape previews restore the previous preview before drawing the new one.
    // Both the removed and new pixels must be recomposited.
    drag.canvas.pendingSyncDirty = null;
    queuePaintedTextureSync(drag.asset, drag.canvas);
  }

  function paintUvBounds(cube, faceName, canvas) {
    const face = cube.faces?.[faceName] || {};
    if (isFaceTiled(face)) return { minU: 0, minV: 0, maxU: canvas.width, maxV: canvas.height };
    const uv = Array.isArray(face.uv) && face.uv.length >= 4 ? face.uv : getBlockbenchBoxUv(cube, faceName);
    const asset = textureAssetForReference(face.texture);
    const scaleU = canvas.width / Math.max(1, asset?.uvWidth || canvas.width);
    const scaleV = canvas.height / Math.max(1, asset?.uvHeight || canvas.height);
    return {
      minU: clamp(Math.floor(Math.min(uv[0], uv[2]) * scaleU), 0, canvas.width),
      minV: clamp(Math.floor(Math.min(uv[1], uv[3]) * scaleV), 0, canvas.height),
      maxU: clamp(Math.ceil(Math.max(uv[0], uv[2]) * scaleU), 0, canvas.width),
      maxV: clamp(Math.ceil(Math.max(uv[1], uv[3]) * scaleV), 0, canvas.height)
    };
  }

  function fillPaintRects(result, asset, rectangles, stroke = null) {
    const { canvas, context } = result;
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    const painted = stroke?.painted?.get(asset._uid);
    const color = paintColorBytes(),
      opacity = paintToolOpacity('fill');
    for (const rectangle of rectangles) {
      const minX = clamp(Math.floor(rectangle.minU), 0, canvas.width),
        maxX = clamp(Math.ceil(rectangle.maxU), 0, canvas.width);
      const minY = clamp(Math.floor(rectangle.minV), 0, canvas.height),
        maxY = clamp(Math.ceil(rectangle.maxV), 0, canvas.height);
      for (let y = minY; y < maxY; y++)
        for (let x = minX; x < maxX; x++) {
          const pixel = y * canvas.width + x;
          if (paintSelectionAllows(state, asset._uid, x, y, canvas.width, canvas.height) && !painted?.[pixel]) {
            if (painted) painted[pixel] = 1;
            blendPaintPixel(image.data, (y * canvas.width + x) * 4, color, opacity, 'fill');
          }
        }
    }
    context.putImageData(image, 0, 0);
    queuePaintedTextureSync(asset, result.canvas);
  }

  function paintColorBytes(color = state.paintColor) {
    if (color !== cachedPaintColor) {
      cachedPaintColor = color;
      const value = cachedPaintColor.slice(1);
      cachedPaintColorBytes = [0, 2, 4].map((index) => Number.parseInt(value.slice(index, index + 2), 16));
    }
    return cachedPaintColorBytes;
  }

  function blendPaintPixel(data, offset, color, opacity, tool = 'fill') {
    const destinationAlpha = data[offset + 3] / 255;
    if (state.paintIgnoreTransparent && destinationAlpha <= 0) return;
    if (paintToolErasing(tool)) {
      if (!state.alphaLock) data[offset + 3] = Math.round(data[offset + 3] * (1 - opacity));
      return;
    }
    if (state.alphaLock && destinationAlpha <= 0) return;
    if (state.alphaLock) {
      for (let channel = 0; channel < 3; channel++)
        data[offset + channel] = Math.round(data[offset + channel] * (1 - opacity) + color[channel] * opacity);
      return;
    }
    const outputAlpha = opacity + destinationAlpha * (1 - opacity);
    for (let channel = 0; channel < 3; channel++)
      data[offset + channel] =
        outputAlpha <= 0
          ? 0
          : Math.round(
              (color[channel] * opacity + data[offset + channel] * destinationAlpha * (1 - opacity)) / outputAlpha
            );
    data[offset + 3] = Math.round(outputAlpha * 255);
  }

  function replacePaintColor(result, point, contiguous, clip = null, assetUid = null, stroke = null) {
    const { canvas, context } = result;
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    const source = stroke?.originals?.get(assetUid)?.data || image.data;
    const painted = stroke?.painted?.get(assetUid);
    const startX = clamp(Math.floor(point[0]), 0, canvas.width - 1);
    const startY = clamp(Math.floor(point[1]), 0, canvas.height - 1);
    const startOffset = (startY * canvas.width + startX) * 4;
    // Dragging over a region already filled by this stroke must not rerun a
    // full-image scan or flood fill for every pointer sample.
    if (painted?.[startY * canvas.width + startX]) return;
    const target = [...source.slice(startOffset, startOffset + 4)];
    const matches = (pixel) => {
      const offset = pixel * 4;
      return (
        source[offset] === target[0] &&
        source[offset + 1] === target[1] &&
        source[offset + 2] === target[2] &&
        source[offset + 3] === target[3]
      );
    };
    const insideClip = (x, y) =>
      (!clip || (x >= clip.minU && y >= clip.minV && x < clip.maxU && y < clip.maxV)) &&
      paintSelectionAllows(state, assetUid, x, y, canvas.width, canvas.height);
    const color = paintColorBytes();
    const opacity = paintToolOpacity('fill');
    if (!contiguous) {
      for (let pixel = 0; pixel < canvas.width * canvas.height; pixel++) {
        const x = pixel % canvas.width,
          y = Math.floor(pixel / canvas.width);
        if (insideClip(x, y) && matches(pixel) && !painted?.[pixel]) {
          if (painted) painted[pixel] = 1;
          blendPaintPixel(image.data, pixel * 4, color, opacity);
        }
      }
    } else {
      const visited = new Uint8Array(canvas.width * canvas.height);
      const pending = [startY * canvas.width + startX];
      while (pending.length) {
        const pixel = pending.pop();
        const x = pixel % canvas.width,
          y = Math.floor(pixel / canvas.width);
        if (visited[pixel] || !insideClip(x, y) || !matches(pixel)) continue;
        visited[pixel] = 1;
        if (!painted?.[pixel]) {
          if (painted) painted[pixel] = 1;
          blendPaintPixel(image.data, pixel * 4, color, opacity);
        }
        if (x > 0) pending.push(pixel - 1);
        if (x + 1 < canvas.width) pending.push(pixel + 1);
        if (y > 0) pending.push(pixel - canvas.width);
        if (y + 1 < canvas.height) pending.push(pixel + canvas.width);
      }
    }
    context.putImageData(image, 0, 0);
  }

  function allTextureUvEntriesForAsset(asset) {
    const references = new Set(
      textureAtlasReferences(asset, state.textureAssets.indexOf(asset)).flatMap((reference) => [
        reference,
        reference.startsWith('#') ? reference.slice(1) : `#${reference}`
      ])
    );
    const entries = [];
    for (const cube of state.project.elements.filter((element) => element.type === 'cube')) {
      for (const faceName of CUBE_FACE_NAMES) {
        const face = cube.faces?.[faceName];
        if (isFaceTiled(face)) continue;
        if (isCubeFaceCulled(face) || !references.has(String(effectiveFaceTextureReference(face)))) continue;
        const uv =
          Array.isArray(face?.uv) && face.uv.length >= 4
            ? face.uv.map(Number)
            : getBlockbenchBoxUv(cube, faceName).map(Number);
        entries.push({ cube, faceName, uv });
      }
    }
    return entries;
  }

  function recordBucketHistory(asset, canvas, stroke = null) {
    if (stroke?.assets.has(asset._uid)) return;
    pushTexturePaintHistory(asset, canvas, stroke?.group || null);
    stroke?.assets.add(asset._uid);
    if (stroke) {
      stroke.originals ||= new Map();
      stroke.painted ||= new Map();
      stroke.canvases ||= new Map();
      if (['color', 'contiguous'].includes(stroke.scope ?? state.paintBucketScope))
        stroke.originals.set(asset._uid, canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height));
      stroke.painted.set(asset._uid, new Uint8Array(canvas.width * canvas.height));
      stroke.canvases.set(asset._uid, { asset, canvas });
    }
  }

  function finishTextureBucketStroke(stroke) {
    if (!stroke?.canvases?.size) return;
    syncPaintedTextureNow();
    for (const { asset, canvas } of stroke.canvases.values()) commitPaintedTextureAsset(asset, canvas);
    renderScene();
  }

  async function bucketCanvasForAsset(asset, stroke = null) {
    if (asset?.animation?.enabled && !boundPaintLayer(asset, textureCanvas) && !activeLayer(asset)) return null;
    const cached = stroke?.canvases?.get(asset._uid);
    if (cached) return { canvas: cached.canvas, context: cached.canvas.getContext('2d') };
    if (asset._uid === state.activeTextureUid) {
      if (!boundPaintLayer(asset, textureCanvas)) bindPaintCanvas(asset, textureCanvas, activeLayer(asset)?.uid);
      return { canvas: textureCanvas, context: textureCtx };
    }
    return paintCanvasForAsset(asset);
  }

  async function paintBucketAsset(asset, point, rectangles = null, contiguous = false, clip = null, stroke = null) {
    const result = await bucketCanvasForAsset(asset, stroke);
    if (!result) return false;
    recordBucketHistory(asset, result.canvas, stroke);
    if (rectangles) fillPaintRects(result, asset, rectangles, stroke);
    else {
      replacePaintColor(result, point, contiguous, clip, asset._uid, stroke);
      queuePaintedTextureSync(asset, result.canvas);
    }
    if (!stroke) {
      syncPaintedTextureNow();
      commitPaintedTextureAsset(asset, result.canvas);
    }
    return true;
  }

  async function paintBucketElement(cube, stroke = null) {
    const byAsset = new Map();
    for (const faceName of CUBE_FACE_NAMES) {
      const existing = cube.faces?.[faceName];
      if (isCubeFaceCulled(existing)) continue;
      const asset = textureAssetForReference(existing?.texture);
      if (!asset) continue;
      const list = byAsset.get(asset) || [];
      list.push(faceName);
      byAsset.set(asset, list);
    }
    let painted = 0;
    for (const [asset, faceNames] of byAsset) {
      const result = await bucketCanvasForAsset(asset, stroke);
      if (!result) continue;
      recordBucketHistory(asset, result.canvas, stroke);
      fillPaintRects(
        result,
        asset,
        faceNames.map((faceName) => paintUvBounds(cube, faceName, result.canvas)),
        stroke
      );
      if (!stroke) {
        syncPaintedTextureNow();
        commitPaintedTextureAsset(asset, result.canvas);
      }
      painted++;
    }
    if (painted && !stroke) {
      invalidateAllRenderGeometry();
      markDirty();
      renderScene();
    }
    return painted > 0;
  }

  async function applyTextureBucket(
    asset,
    point,
    hitEntry = null,
    stroke = null,
    { wholeLayer = false, scope = null } = {}
  ) {
    const imageProject = state.project.formatId === 'image';
    scope ??= imageProject ? state.paintImageBucketScope : state.paintBucketScope;
    if (stroke) stroke.scope ??= scope;
    if (wholeLayer || (imageProject && scope === 'all')) {
      const result = await bucketCanvasForAsset(asset, stroke);
      if (!result) return;
      recordBucketHistory(asset, result.canvas, stroke);
      fillPaintRects(
        result,
        asset,
        [{ minU: 0, minV: 0, maxU: result.canvas.width, maxV: result.canvas.height }],
        stroke
      );
      if (!stroke) {
        syncPaintedTextureNow();
        commitPaintedTextureAsset(asset, result.canvas);
      }
      return;
    }
    // Standalone images have no model faces. In particular, never inherit the
    // model bucket's saved single-face restriction or its scope selection.
    if (imageProject) {
      await paintBucketAsset(asset, point, null, scope === 'contiguous', null, stroke);
      return;
    }
    if (scope === 'element') {
      if (!hitEntry?.cube) return toast('請指向一個元素的貼圖面');
      if (!(await paintBucketElement(hitEntry.cube, stroke))) toast('這個元素沒有可繪畫的貼圖');
      return;
    }
    if (scope === 'face') {
      if (!hitEntry?.cube || !hitEntry.faceName) return toast('請指向一個貼圖面');
      const result = await bucketCanvasForAsset(asset, stroke);
      if (!result) return;
      recordBucketHistory(asset, result.canvas, stroke);
      fillPaintRects(result, asset, [paintUvBounds(hitEntry.cube, hitEntry.faceName, result.canvas)], stroke);
      if (!stroke) {
        syncPaintedTextureNow();
        commitPaintedTextureAsset(asset, result.canvas);
      }
      return;
    }
    const singleFaceClip =
      state.paintBucketSingleFace && hitEntry?.cube && hitEntry.faceName
        ? paintUvBounds(
            hitEntry.cube,
            hitEntry.faceName,
            asset._uid === state.activeTextureUid
              ? textureCanvas
              : {
                  width: asset.uvWidth || state.project.textureSize?.[0] || 16,
                  height: asset.uvHeight || state.project.textureSize?.[1] || 16
                }
          )
        : null;
    if (state.paintBucketSingleFace && !singleFaceClip) return toast('單面局限時請先指向一個貼圖面');
    await paintBucketAsset(asset, point, null, scope === 'contiguous', singleFaceClip, stroke);
  }

  function pushTexturePaintHistory(asset, canvas = textureCanvas, group = null, operationId = null) {
    const tool =
      state.tool === 'symmetrySmear' ? 'symmetry-smear' : PAINT_TOOLS.includes(state.tool) ? state.tool : 'paint';
    const id = requireOperation(operationId || `core.texture.${tool}`);
    noteJournalOperation(id, group || Symbol(id));
    // The desktop journal records this stroke alongside every other project
    // edit. Keeping a second paint-only undo stack gives the two histories
    // incompatible ordering when the user switches tools or modes.
    if (window.cubeBricksDesktop?.checkoutProjectJournal) return;
    const entry = {
      uid: asset._uid,
      source: asset.source || canvas.toDataURL('image/png'),
      layers: asset.layers ? structuredClone(asset.layers) : null,
      activeLayerUid: asset.activeLayerUid || null,
      animation: asset.animation ? structuredClone(asset.animation) : null,
      width: asset.uvWidth || canvas.width,
      height: asset.uvHeight || canvas.height,
      group
    };
    state.paintHistory.push(entry);
    if (state.paintHistory.length > 60) state.paintHistory.shift();
    state.paintFuture.length = 0;
    return entry;
  }

  function paintPixelWitness(surface) {
    let alpha = false,
      opaque = false,
      changed = false;
    for (const tile of surface?.strokeAppliedTiles || []) {
      const before = tile.original,
        after = tile.image.data;
      for (let offset = 0; offset < before.length; offset += 4) {
        if (before[offset + 3] !== after[offset + 3]) return { alpha: true, opaque, changed: true };
        if (
          before[offset] === after[offset] &&
          before[offset + 1] === after[offset + 1] &&
          before[offset + 2] === after[offset + 2]
        )
          continue;
        changed = true;
        if (after[offset + 3] === 255) opaque = true;
      }
    }
    return { alpha, opaque, changed };
  }

  function commitPaintedTextureAsset(asset, canvas, surface = null) {
    const profile = performanceMonitor.enabled;
    const startedAt = profile ? performance.now() : 0;
    if (!asset || !canvas || (state.textureAssets && !state.textureAssets.includes(asset))) {
      releasePaintCanvas(canvas);
      return;
    }
    if (asset.animation?.enabled && !boundPaintLayer(asset, canvas) && !activeLayer(asset)) return;
    const layer = boundPaintLayer(asset, canvas) || activeLayer(asset);
    const editableMatches = editablePaintSourceMatches(asset, textureCanvas, layer);
    const previous = layer ? layer.source : asset.source;
    const witness = surface ? paintPixelWitness(surface) : null;
    if (witness && !witness.changed) {
      releasePaintCanvas(canvas);
      return;
    }
    const editedSource = canvas.toDataURL('image/png');
    const encodedAt = profile ? performance.now() : 0;
    const live = livePaintTextureSources?.get(asset._uid);
    const oldCompositeSource = asset.source;
    const canReuseComposite =
      surface && live?.editableSource === canvas && live.savedSource === asset.source && live.layerUid === layer?.uid;
    if (layer) layer.source = editedSource;
    // A sole, fully visible normal layer already is the final image. Avoid
    // PNG-encoding the entire texture a second time. Keep the owned composite
    // and layer cache: the editable canvas gets reused by later strokes.
    const directLayer =
      layer &&
      asset.layers?.length === 1 &&
      asset.layers[0] === layer &&
      !asset.animation?.enabled &&
      layer.visible !== false &&
      Number(layer.opacity ?? 100) === 100 &&
      (!layer.blendMode || layer.blendMode === 'normal') &&
      !layer.maskLayerUid;
    const composite = canReuseComposite
      ? live.source
      : layer
        ? compositeLayers(asset, canvas, null, null, null, layer.uid)
        : canvas;
    const compositedAt = profile ? performance.now() : 0;
    asset.source = directLayer || !layer ? editedSource : composite.toDataURL('image/png');
    if (profile) {
      const sourceReadyAt = performance.now();
      performanceMonitor.record('paint.commitLayerPng', encodedAt - startedAt);
      performanceMonitor.record('paint.commitComposite', compositedAt - encodedAt);
      performanceMonitor.record('paint.commitCompositePng', sourceReadyAt - compositedAt);
    }
    if (window.cubeBricksDesktop?.checkoutProjectJournal) {
      noteCanvasHistoryImage(previous, editedSource, witness || {});
      rememberDecodedRaster(asset.source, composite);
      if (layer && editedSource !== asset.source) rememberDecodedRaster(editedSource, canvas);
      // Compute pixel identity while the user is still working; the undo key
      // must not be what first starts decoding the previous stroke's PNG.
      for (const source of new Set([asset.source, editedSource]))
        void Promise.resolve(historyImageFingerprint(source)).catch(() => {});
    }
    // UV units are independent of the PNG's physical pixel density. Painting
    // must not silently rewrite imported Blockbench uv_width/uv_height.
    asset.uvWidth ||= canvas.width;
    asset.uvHeight ||= canvas.height;
    asset.kind = 'PNG';
    const isEditableAsset = asset._uid === state.activeTextureUid && (!layer || activeLayer(asset)?.uid === layer.uid);
    if (isEditableAsset && canvas !== textureCanvas) {
      const dirty = surface?.strokeAppliedBounds;
      const copyPatch =
        editableMatches && dirty && textureCanvas.width === canvas.width && textureCanvas.height === canvas.height;
      if (textureCanvas.width !== canvas.width) textureCanvas.width = canvas.width;
      if (textureCanvas.height !== canvas.height) textureCanvas.height = canvas.height;
      textureCtx.imageSmoothingEnabled = false;
      if (copyPatch) {
        const { minX, minY, maxX, maxY } = dirty;
        const width = maxX - minX + 1,
          height = maxY - minY + 1;
        textureCtx.clearRect(minX, minY, width, height);
        textureCtx.drawImage(canvas, minX, minY, width, height, minX, minY, width, height);
      } else {
        textureCtx.clearRect(0, 0, canvas.width, canvas.height);
        textureCtx.drawImage(canvas, 0, 0);
        updateTexturePreviewFrame(asset.uvWidth, asset.uvHeight);
      }
    }
    if (isEditableAsset) rememberEditablePaintSource(asset, textureCanvas, layer);
    if (canReuseComposite) {
      const dirty = surface.strokeAppliedBounds;
      if (dirty && live.patchOnly)
        rememberPaintHistoryRegion(oldCompositeSource, asset.source, {
          x: dirty.minX,
          y: dirty.minY,
          width: dirty.maxX - dirty.minX + 1,
          height: dirty.maxY - dirty.minY + 1
        });
      live.savedSource = asset.source;
      live.patchOnly = true;
      if (layer) {
        const raster = layerRasterCache.get(layer.uid);
        if (raster) raster.savedSource = editedSource;
      }
      const animation = animationRasterCache?.get(asset._uid);
      if (animation) animation.source = asset.source;
    } else syncRendererTextureAsset(asset, composite, true, null, layer?.uid);
    const item = $$('.texture-item').find((node) => node.dataset.textureUid === asset._uid);
    const thumbnail = item?.querySelector('.texture-thumb');
    if (thumbnail) thumbnail.style.backgroundImage = `url("${asset.source}")`;
    markDirty();
    releasePaintCanvas(canvas);
    if (profile) performanceMonitor.record('paint.commitTotal', performance.now() - startedAt);
  }

  function replayTexturePaintPoints(drag) {
    const points = drag.pendingPoints.splice(0);
    for (const point of points) {
      if (PAINT_SHAPE_TOOLS.includes(drag.tool)) drawPaintShape(drag, point);
      else drawPaintSegment(drag, drag.last || point, point);
      drag.last = point;
    }
  }

  function finishTexturePaintDrag(drag) {
    if (!drag || drag.finished) return;
    drag.finished = true;
    const surfaces = drag.touchedSurfaces?.size ? [...drag.touchedSurfaces] : [];
    // Committing uploads the final composited texture. A queued live patch for
    // the same assets would upload twice and could race behind that final image.
    try {
      syncPaintedTextureNow();
      for (const surface of surfaces) commitPaintedTextureAsset(surface.asset, surface.canvas, surface);
    } finally {
      for (const snapshot of drag.paintHitAlphaSnapshots?.values() || []) releasePaintAlphaSnapshot(snapshot);
      drag.paintHitAlphaSnapshots?.clear();
      releasePaintCanvas(drag.canvas);
    }
  }
  return {
    prepareHolisticPaintSurface,
    flushHolisticPaintSurface,
    extendPaintDirtyRect,
    touchScenePaintSurface,
    capturePaintStyle,
    paintPointFromEvent,
    paintPointInside,
    faceUvPixelSlots,
    paintFaceDepthNeighbors,
    updateTextureBrushCursor,
    refreshTextureBrushCursor: () => brushPreview.update(),
    syncPaintedTextureNow,
    discardPaintedTextureSync,
    queuePaintedTextureSync,
    drawPaintSegment,
    drawBrushConnection,
    drawPaintShape,
    drawScreenPaintPixel,
    flushScreenPaintSurface,
    resetScreenPaintPreview,
    paintUvBounds,
    allTextureUvEntriesForAsset,
    applyTextureBucket,
    finishTextureBucketStroke,
    pushTexturePaintHistory,
    commitPaintedTextureAsset,
    replayTexturePaintPoints,
    finishTexturePaintDrag
  };
}
