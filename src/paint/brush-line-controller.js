import { rasterBrushLine, brushLinePixels } from './brush-line-raster.js';

export function createBrushLinePainter({
  capturePaintStyle,
  touchScenePaintSurface,
  drawPaintPixel,
  paintBrushDepthStamp,
  flushPaintStroke
}) {
  return function drawBrushConnection(surface, from, to, sync = true) {
    const root = surface.rootDrag || surface,
      style = root.paintStyle || capturePaintStyle('brush');
    const key = `${from}:${to}:${style.size}:${style.shape}:${style.aa}`;
    const rasters = (root.brushConnectionRasters ||= new Map());
    if (!rasters.has(key)) rasters.set(key, rasterBrushLine(from, to, style));
    const raster = rasters.get(key),
      mapping = surface.brushMapping;
    touchScenePaintSurface(surface);
    surface.context.save();
    try {
      surface.context.imageSmoothingEnabled = false;
      for (const [sx, sy, coverage] of brushLinePixels(raster)) {
        const [x, y] = mapping ? mapping.point(sx, sy) : [sx, sy];
        const clip = surface.tiledFaceBounds || surface.clip;
        if (
          (surface.wrapTexture || !clip || (x >= clip.minU && y >= clip.minV && x < clip.maxU && y < clip.maxV)) &&
          (surface.mapPixel ||
            surface.wrapTexture ||
            surface.tiledFaceBounds ||
            (x >= 0 && y >= 0 && x < surface.canvas.width && y < surface.canvas.height))
        )
          drawPaintPixel(surface, x, y, coverage, 'brush', style.opacity);
        if (surface.depthEdges?.length) paintBrushDepthStamp(surface, x, y, [[0, 0, coverage]], style.opacity);
      }
    } finally {
      surface.context.restore();
    }
    flushPaintStroke(surface, sync);
  };
}
