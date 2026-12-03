import { activeLayer, layerRasterCache, loadRaster } from '../common/core/texture-features.js';
import { editablePaintSourceMatches } from './canvas-layer-binding.js';
import { brushPixelOffsets, facePixelFrame, footprintWorldLines, brushPreviewLine } from './brush-footprint.js';
import { sceneBrushConnection, brushFacePixelCenter } from './stroke-connection.js';
import { brushPreviewFilter } from './brush-preview-filter.js';
import { brushDepthPixels } from './brush-depth.js';
import { releasePaintAlphaSnapshot } from './alpha-snapshot.js';
import { rasterScreenPaint, screenPaintGrid, screenPaintPoint } from './screen-space.js';
import { tiledFacePaintBounds } from './tiled-face.js';

// This sampler never prepares/clones layers, writes pixels or enters history.
// Its temporary sparse masks grow with the stamp, not with texture dimensions.
export function createSceneBrushPreviewData({
  state,
  sceneCanvas,
  sceneRenderer,
  textureCanvas,
  animationRasterCache,
  getTextureAtlasEntries,
  scenePaintHit,
  facePaintTarget,
  facePaintUvPoint,
  facePaintUvContinuous,
  faceBrushSymmetryMapping,
  paintUvBounds,
  isFaceTiled,
  paintSymmetryRelatedHits,
  hitKey,
  screenCellPaintHits,
  screenCellUvFootprint,
  capturePaintStyle,
  paintFaceDepthNeighbors,
  loadLayerRaster = loadRaster
}) {
  const pendingLayerRasters = new WeakMap();
  function prepareAlphaLayer(asset, layer, project) {
    const source = layer.source;
    const pending = pendingLayerRasters.get(layer);
    if (pending?.source === source) return pending.promise;
    const promise = loadLayerRaster(source)
      .then((canvas) => {
        if (
          state.project === project &&
          state.textureAssets.includes(asset) &&
          asset.layers?.includes(layer) &&
          layer.source === source
        )
          layerRasterCache.set(layer.uid, { canvas, savedSource: source });
      })
      .finally(() => {
        if (pendingLayerRasters.get(layer)?.promise === promise) pendingLayerRasters.delete(layer);
      });
    pendingLayerRasters.set(layer, { source, promise });
    return promise;
  }
  return async function preview(
    clientX,
    clientY,
    screenSpace = false,
    pause = () => Promise.resolve(),
    shiftKey = false
  ) {
    const smear = state.tool === 'symmetrySmear';
    const style = capturePaintStyle(smear ? 'symmetrySmear' : 'brush');
    if (!style || (style.erase && style.alphaLock)) return [];
    const project = state.project,
      groups = new Map(),
      surfaces = new Map(),
      alphaLoads = new Map();
    const session = {
      tool: smear ? 'symmetrySmear' : 'brush',
      multiSurface: true,
      paintSymmetryCaches: new Map(),
      paintHitAlphaSnapshots: new Map()
    };
    let pointerHit = null;
    function surface(hit) {
      const target = facePaintTarget(hit);
      if (!target) return null;
      const asset = target.asset;
      if (!surfaces.has(asset._uid)) {
        const layer = activeLayer(asset);
        const composite = animationRasterCache?.get(asset._uid)?.canvas;
        const cached = layerRasterCache.get(layer?.uid);
        const raster = cached?.savedSource === layer?.source ? cached?.canvas : null;
        const entry = getTextureAtlasEntries?.().find((item) => item.uid === asset._uid);
        const editable =
          state.activeTextureUid === asset._uid && editablePaintSourceMatches(asset, textureCanvas, layer)
            ? textureCanvas
            : null;
        // Geometry-only hover needs dimensions, not a decoded editable layer.
        // The atlas/composite already exists before the first brush stroke.
        const canvas =
          raster ||
          editable ||
          (entry && { width: entry.width, height: entry.height }) ||
          composite ||
          (!layer && state.activeTextureUid === asset._uid ? textureCanvas : null);
        const missingAlpha = !smear && state.alphaLock && layer && !raster && !editable;
        if (missingAlpha && layer.source) alphaLoads.set(layer, prepareAlphaLayer(asset, layer, project));
        surfaces.set(
          asset._uid,
          !canvas || missingAlpha || (asset.animation?.enabled && !layer && !(smear && style.allLayers))
            ? null
            : {
                canvas,
                filter: brushPreviewFilter(
                  smear ? { ...state, alphaLock: false, paintIgnoreTransparent: false } : state,
                  asset,
                  canvas,
                  composite || canvas
                )
              }
        );
      }
      const base = surfaces.get(asset._uid);
      return base && { ...target, ...base, tiled: isFaceTiled(target.cube.faces?.[target.faceName]) };
    }
    function groupFor(hit, target) {
      const key = hitKey(hit);
      if (groups.has(key)) return groups.get(key);
      const uv = hit.facePoints?.map((point) => facePaintUvContinuous({ ...hit, point }, target, target.canvas));
      const frame = uv && facePixelFrame(uv, hit.facePoints, hit.normal);
      if (!frame) return null;
      const minU = Math.floor(frame.minU),
        minV = Math.floor(frame.minV);
      const width = Math.max(1, Math.ceil(frame.maxU) - minU),
        height = Math.max(1, Math.ceil(frame.maxV) - minV);
      const clip = target.tiled
        ? tiledFacePaintBounds(target.cube, target.faceName)
        : paintUvBounds(target.cube, target.faceName, target.canvas);
      const group = {
        pixels: new Set(),
        width,
        frame: {
          ...frame,
          point: (x, y) => frame.point(x + minU, y + minV),
          minU: frame.minU - minU,
          maxU: frame.maxU - minU,
          minV: frame.minV - minV,
          maxV: frame.maxV - minV
        },
        add(x, y) {
          if (x < clip.minU || x >= clip.maxU || y < clip.minV || y >= clip.maxV) return;
          const px = target.tiled ? ((x % target.canvas.width) + target.canvas.width) % target.canvas.width : x;
          const py = target.tiled ? ((y % target.canvas.height) + target.canvas.height) % target.canvas.height : y;
          if (!target.filter.allows(px, py)) return;
          const localX = x - minU,
            localY = y - minV;
          if (localX >= 0 && localY >= 0 && localX < width && localY < height)
            group.pixels.add(localY * width + localX);
        }
      };
      groups.set(key, group);
      return group;
    }
    function stamp(sourceHit, hit, offsets) {
      const target = surface(hit);
      if (!target) return;
      let point, mapping;
      if (sourceHit !== hit && hit.symmetryPermutation) {
        const source = surface(sourceHit);
        if (!source) return;
        point = facePaintUvPoint(sourceHit, source, source.canvas, !source.tiled);
        mapping = faceBrushSymmetryMapping(sourceHit, source, hit, target);
      }
      if (mapping && point) {
        offsets = mapping.offsets(offsets);
        point = mapping.point(...point);
      } else point = facePaintUvPoint(hit, target, target.canvas, !target.tiled);
      if (!point) return;
      const group = groupFor(hit, target);
      if (!group) return;
      for (const [x, y] of offsets) group.add(point[0] + x, point[1] + y);
      if (style.depth > 0 && !target.tiled && sceneRenderer.getCubeFaceQuads) {
        const quads = sceneRenderer.getCubeFaceQuads(hit.uid, hit.cubeUid || hit.uid);
        for (const edge of paintFaceDepthNeighbors(hit, target)) {
          const quad = quads.find((quad) => quad.faceName === edge.faceName);
          const neighbor = quad && surface(quad),
            next = neighbor && groupFor(quad, neighbor);
          if (next)
            for (const [x, y] of brushDepthPixels(...point, offsets, edge, Math.min(32, Math.round(style.depth))))
              next.add(x, y);
        }
      }
    }
    try {
      if (screenSpace) {
        session.screenGrid = screenPaintGrid(sceneCanvas.getBoundingClientRect(), state.paintScreenHeight);
        session.screenHits = new Map();
        const point = screenPaintPoint(session.screenGrid, clientX, clientY);
        const endpoint = {
          index: point[1] * session.screenGrid.width + point[0],
          hit: scenePaintHit(clientX, clientY, session)
        };
        pointerHit = endpoint.hit;
        const pixels = rasterScreenPaint('brush', point, point, session.screenGrid, {
          size: style.size,
          brushShape: style.shape,
          antialias: style.aa
        });
        let started = performance.now();
        for (const [index] of pixels) {
          for (const { sourceHit, paintHit: hit } of screenCellPaintHits(
            session,
            index,
            endpoint.index === index ? [endpoint] : []
          )) {
            if (smear && sourceHit !== hit) continue;
            const target = surface(hit),
              group = target && groupFor(hit, target);
            if (!group) continue;
            const center = facePaintUvPoint(hit, target, target.canvas, !target.tiled);
            if (!center) continue;
            const bounds = target.tiled
              ? tiledFacePaintBounds(target.cube, target.faceName)
              : paintUvBounds(target.cube, target.faceName, target.canvas);
            for (const [x, y] of screenCellUvFootprint(
              session.screenGrid,
              index,
              hit,
              target,
              target.canvas,
              center,
              bounds,
              sourceHit
            ))
              group.add(x, y);
          }
          // Large screen stamps yield to input/painting rather than blocking it.
          if (performance.now() - started > 5) {
            if ((await pause()) === false || state.project !== project) return [];
            started = performance.now();
          }
        }
      } else {
        const hit = scenePaintHit(clientX, clientY, session);
        pointerHit = hit;
        const offsets = brushPixelOffsets(style.size, style.shape, style.aa);
        for (const source of state.paintBrushOverlay && hit?.coincidentHits?.length
          ? hit.coincidentHits
          : hit
            ? [hit]
            : [])
          for (const target of smear ? [source] : paintSymmetryRelatedHits(source, session))
            stamp(source, target, offsets);
      }
      if (alphaLoads.size) {
        await Promise.all(alphaLoads.values());
        if (
          state.project !== project ||
          (await pause()) === false ||
          [...alphaLoads.keys()].some((layer) => layerRasterCache.get(layer.uid)?.savedSource !== layer.source)
        )
          return [];
        return preview(clientX, clientY, screenSpace, pause, shiftKey);
      }
      const lines = [...groups.values()].flatMap((group) =>
        footprintWorldLines(group.pixels, group.width, group.frame)
      );
      const target = !smear && shiftKey && surface(pointerHit);
      const anchor = target && sceneBrushConnection(project, pointerHit, target.asset._uid);
      if (anchor) {
        const projection = { facePaintUvPoint, facePaintUvContinuous };
        const start = brushFacePixelCenter(anchor, target, target.canvas, projection);
        const end = brushFacePixelCenter(pointerHit, target, target.canvas, projection);
        if (start && end && (start.pixel[0] !== end.pixel[0] || start.pixel[1] !== end.pixel[1]))
          lines.push(
            brushPreviewLine(
              start.frame.point(start.pixel[0] + 0.5, start.pixel[1] + 0.5),
              end.frame.point(end.pixel[0] + 0.5, end.pixel[1] + 0.5),
              end.frame.normal
            )
          );
      }
      return lines;
    } finally {
      for (const base of surfaces.values()) base?.filter.release();
      // scenePaintHit lazily snapshots transparency for its ray filtering.
      for (const snapshot of session.paintHitAlphaSnapshots.values()) releasePaintAlphaSnapshot(snapshot);
    }
  };
}
