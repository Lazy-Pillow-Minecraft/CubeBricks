import { activeLayer, layerRasterCache } from '../common/core/texture-features.js';
import { brushPixelOffsets } from './brush-footprint.js';
import { createBrushSymmetryMapping } from './brush-symmetry.js';
import { paintSelectionAllows } from './selection-controller.js';
import { releasePaintCanvas } from './canvas-layer-binding.js';

const IDENTITY = [0, 1, 2, 3];
const faceKey = (face) => `${face.uid}::${face.cubeUid || face.uid}::${face.faceName}`;
const inside = (slots, x, y) =>
  x + 0.5 >= Math.min(...slots.map((p) => p[0])) &&
  x + 0.5 < Math.max(...slots.map((p) => p[0])) &&
  y + 0.5 >= Math.min(...slots.map((p) => p[1])) &&
  y + 0.5 < Math.max(...slots.map((p) => p[1]));

// Copy from sparse, pre-stroke tiles. A mirrored destination must never feed
// back into the source while the pointer crosses another face in this stroke.
export function createSymmetrySmearController({
  state,
  paintSymmetryFaceGraph,
  textureAssetForReference,
  paintCanvasForAsset,
  prepareHolisticPaintSurface,
  flushHolisticPaintSurface,
  extendPaintDirtyRect,
  touchScenePaintSurface,
  queuePaintedTextureSync
}) {
  function graphFor(root) {
    if (root.smearGraph) return root.smearGraph;
    const graph = paintSymmetryFaceGraph();
    graph.assets = new Map(
      [...graph.records].map(([key, record]) => [
        key,
        textureAssetForReference(record.cube.faces?.[record.faceName]?.texture)
      ])
    );
    graph.paths = new Map();
    root.smearGraph = graph;
    return graph;
  }

  function pathsFrom(graph, source) {
    if (graph.paths.has(source.key)) return graph.paths.get(source.key);
    const queue = [{ key: source.key, permutation: IDENTITY }],
      visited = new Set(),
      paths = [];
    for (let index = 0; index < queue.length; index++) {
      const current = queue[index],
        key = `${current.key}:${current.permutation.join(',')}`;
      if (visited.has(key)) continue;
      visited.add(key);
      const target = graph.records.get(current.key);
      if (index && target) {
        const mapping = createBrushSymmetryMapping(source.uvSlots, target.uvSlots, current.permutation);
        if (mapping) paths.push({ target, mapping, asset: graph.assets.get(current.key) });
      }
      for (const relation of graph.relations.get(current.key) || [])
        queue.push({
          key: relation.targetKey,
          permutation: current.permutation.map((slot) => relation.permutation[slot])
        });
    }
    graph.paths.set(source.key, paths);
    return paths;
  }

  async function surfaceFor(root, asset, layer) {
    root.smearSurfaces ||= new Map();
    const key = `${asset._uid}:${layer?.uid || ''}`;
    if (!root.smearSurfaces.has(key))
      root.smearSurfaces.set(
        key,
        (async () => {
          const result = await paintCanvasForAsset(asset, layer?.uid);
          if (!result) return null;
          const surface = { ...result, asset, layer, rootDrag: root, tool: 'symmetrySmear' };
          surface.baseSurface = surface;
          return surface;
        })()
      );
    return root.smearSurfaces.get(key);
  }

  function layersFor(root, asset) {
    root.smearLayers ||= new Map();
    if (!root.smearLayers.has(asset))
      root.smearLayers.set(
        asset,
        asset.layers?.length
          ? root.paintStyle.allLayers
            ? asset.layers.filter((layer) => layer.type !== 'group')
            : [activeLayer(asset)].filter(Boolean)
          : [null]
      );
    return root.smearLayers.get(asset);
  }

  // Across textures, retain named layer correspondence where possible, then
  // match raster-layer order. Never flatten layers or create missing layers.
  function targetLayer(root, sourceAsset, targetAsset, layer, index) {
    if (sourceAsset === targetAsset) return layer;
    const layers = layersFor(root, targetAsset);
    if (!root.paintStyle.allLayers) return layers[0];
    const named = layer && layers.filter((candidate) => candidate?.name === layer.name);
    const sourceMatches = layer && layersFor(root, sourceAsset).filter((candidate) => candidate?.name === layer.name);
    return named?.length === 1 && sourceMatches.length === 1 ? named[0] : layers[index];
  }

  function originalPixel(surface, x, y) {
    if (x < 0 || y < 0 || x >= surface.canvas.width || y >= surface.canvas.height) return null;
    const { tile } = prepareHolisticPaintSurface(surface, x, y);
    const offset = ((y - tile.y) * tile.width + x - tile.x) * 4;
    return tile.original.subarray(offset, offset + 4);
  }

  function replacePixel(surface, x, y, rgba, coverage) {
    if (
      x < 0 ||
      y < 0 ||
      x >= surface.canvas.width ||
      y >= surface.canvas.height ||
      !paintSelectionAllows(state, surface.asset._uid, x, y, surface.canvas.width, surface.canvas.height)
    )
      return;
    const { base, tile } = prepareHolisticPaintSurface(surface, x, y);
    const lx = x - tile.x,
      ly = y - tile.y,
      pixel = ly * tile.width + lx,
      offset = pixel * 4;
    const amount = Math.round(Math.max(0, Math.min(1, coverage)) * 255);
    if (amount <= tile.coverage[pixel]) return;
    const blend = (surface.rootDrag.paintStyle.opacity * amount) / 255;
    const before = tile.original,
      output = tile.image.data;
    const alpha = before[offset + 3] * (1 - blend) + rgba[3] * blend;
    const next = [0, 0, 0, Math.round(alpha)];
    for (let channel = 0; channel < 3; channel++)
      next[channel] =
        alpha > 0
          ? Math.round(
              (before[offset + channel] * before[offset + 3] * (1 - blend) + rgba[channel] * rgba[3] * blend) / alpha
            )
          : 0;
    tile.coverage[pixel] = amount;
    if (next.every((value, channel) => value === output[offset + channel])) return;
    touchScenePaintSurface(surface);
    output.set(next, offset);
    const dirty = tile.dirty;
    if (dirty) {
      dirty.minX = Math.min(dirty.minX, lx);
      dirty.minY = Math.min(dirty.minY, ly);
      dirty.maxX = Math.max(dirty.maxX, lx);
      dirty.maxY = Math.max(dirty.maxY, ly);
    } else tile.dirty = { minX: lx, minY: ly, maxX: lx, maxY: ly };
    base.strokeDirtyTiles.add(tile);
    extendPaintDirtyRect(base, x, y);
  }

  async function pixels(root, asset, points, hit = null) {
    if (root.canceled || root.project !== state.project) return;
    const graph = graphFor(root);
    const records = hit
      ? [graph.records.get(faceKey(hit))].filter(Boolean)
      : [...graph.records.values()].filter((record) => graph.assets.get(record.key) === asset);
    for (const source of records) {
      const paths = pathsFrom(graph, source).filter((path) => path.asset);
      if (!paths.length) continue;
      const candidates = points.filter(([x, y]) => inside(source.uvSlots, x, y));
      if (!candidates.length) continue;
      const layers = layersFor(root, asset);
      for (let index = 0; index < layers.length; index++) {
        const layer = layers[index],
          sourceSurface = await surfaceFor(root, asset, layer);
        if (!sourceSurface || root.canceled || root.project !== state.project) continue;
        for (const path of paths) {
          const mappedLayer = targetLayer(root, asset, path.asset, layer, index);
          if (path.asset.layers?.length && !mappedLayer) continue;
          const targetSurface = await surfaceFor(root, path.asset, mappedLayer);
          if (!targetSurface || root.canceled || root.project !== state.project) continue;
          for (const [x, y, coverage = 1] of candidates) {
            if (!paintSelectionAllows(state, asset._uid, x, y, sourceSurface.canvas.width, sourceSurface.canvas.height))
              continue;
            const rgba = originalPixel(sourceSurface, x, y);
            if (!rgba || (!root.paintStyle.includeTransparent && !rgba[3])) continue;
            const [tx, ty] = path.mapping.point(x, y);
            if (inside(path.target.uvSlots, tx, ty)) replacePixel(targetSurface, tx, ty, rgba, coverage);
          }
        }
      }
    }
  }

  async function segment(root, asset, from, to, hit = null) {
    const style = root.paintStyle,
      points = new Map();
    const offsets = brushPixelOffsets(style.size, style.shape, style.aa);
    const dx = to[0] - from[0],
      dy = to[1] - from[1],
      steps = Math.max(1, Math.abs(dx), Math.abs(dy));
    for (let step = 0; step <= steps; step++) {
      const x = Math.round(from[0] + (dx * step) / steps),
        y = Math.round(from[1] + (dy * step) / steps);
      for (const [ox, oy, coverage] of offsets) {
        const key = `${x + ox}:${y + oy}`,
          previous = points.get(key);
        if (!previous || previous[2] < coverage) points.set(key, [x + ox, y + oy, coverage]);
      }
    }
    await pixels(root, asset, [...points.values()], hit);
    flush(root);
  }

  function flush(root) {
    for (const surface of root.touchedSurfaces) {
      if (!flushHolisticPaintSurface(surface)) continue;
      // Publish every changed layer before the once-per-frame composite. The
      // atlas sync coalesces several layers of one texture into one upload.
      if (surface.layer)
        layerRasterCache.set(surface.layer.uid, { canvas: surface.canvas, savedSource: surface.layer.source });
      queuePaintedTextureSync(surface.asset, surface.canvas);
    }
  }

  async function release(root) {
    for (const promise of root.smearSurfaces?.values() || []) {
      const surface = await promise;
      if (surface) releasePaintCanvas(surface.canvas);
    }
    root.smearSurfaces?.clear();
    for (const surface of root.assetSurfaces?.values() || []) releasePaintCanvas(surface.canvas);
  }
  return { segment, pixels, flush, release };
}
