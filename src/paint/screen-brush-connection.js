import { rasterBrushLine, brushLinePixels } from './brush-line-raster.js';
import { brushFacePixelCenter, sceneBrushConnection } from './stroke-connection.js';
import { screenPaintPoint } from './screen-space.js';
import { dot3 } from '../utils/math/vector3.js';

// Once the endpoints name the same face, intersect the screen brush with that
// face's plane directly. An intervening cube must not receive the connector.
function faceSampler(renderer, source, targets) {
  const [a, b, c] = source.facePoints;
  const u = b.map((n, i) => n - a[i]),
    v = c.map((n, i) => n - a[i]);
  const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const uu = dot3(u, u),
    uv = dot3(u, v),
    vv = dot3(v, v),
    determinant = uu * vv - uv * uv;
  return (x, y) => {
    const ray = renderer.rayAt(x, y);
    if (!ray || Math.abs(determinant) < 1e-12) return [];
    const denominator = dot3(normal, ray.direction);
    if (Math.abs(denominator) < 1e-10) return [];
    const distance =
      dot3(
        normal,
        a.map((n, i) => n - ray.origin[i])
      ) / denominator;
    if (distance <= 0) return [];
    const point = ray.origin.map((n, i) => n + ray.direction[i] * distance),
      offset = point.map((n, i) => n - a[i]);
    const s = (dot3(offset, u) * vv - dot3(offset, v) * uv) / determinant;
    const t = (dot3(offset, v) * uu - dot3(offset, u) * uv) / determinant;
    const sourceHit = { ...source, point };
    return targets.map((target) => {
      const [a, b, c] = (target.symmetryPermutation || [0, 1, 2, 3]).slice(0, 3).map((slot) => target.facePoints[slot]);
      const point = a.map((n, i) => n + (b[i] - n) * s + (c[i] - n) * t);
      return { sourceHit, paintHit: { ...target, point } };
    });
  };
}

export function createScreenBrushConnection({
  state,
  sceneRenderer,
  facePaintTarget,
  ensureScenePaintAssetSurface,
  facePaintUvPoint,
  facePaintUvContinuous,
  paintSymmetryRelatedHits
}) {
  const projection = { facePaintUvPoint, facePaintUvContinuous };
  return async (drag, hit) => {
    const target = facePaintTarget(hit),
      grid = drag.screenGrid;
    const previous = target && sceneBrushConnection(drag.project, hit, target.asset._uid);
    if (!previous) return null;
    const surface = await ensureScenePaintAssetSurface(drag, target.asset);
    if (!surface || drag.canceled) return null;
    const start = brushFacePixelCenter(previous, target, surface.canvas, projection);
    const end = brushFacePixelCenter(hit, target, surface.canvas, projection);
    if (!start || !end) return null;
    const screen = (point) => {
      const p = sceneRenderer.projectPoint(point);
      return p.behind ? null : screenPaintPoint(grid, grid.left + p.x, grid.top + p.y);
    };
    const from = screen(start.hit.point),
      to = screen(end.hit.point);
    if (!from || !to) return null;
    const rows = rasterBrushLine(from, to, drag.paintStyle);
    const sources = state.paintBrushOverlay && hit.coincidentHits?.length ? hit.coincidentHits : [hit];
    const samplers = sources.map((source) =>
      faceSampler(sceneRenderer, source, paintSymmetryRelatedHits(source, drag))
    );
    return {
      from,
      to,
      hit: end.hit,
      *pixels() {
        for (const [x, y, coverage] of brushLinePixels(rows))
          if (x >= 0 && y >= 0 && x < grid.width && y < grid.height) yield [y * grid.width + x, coverage];
      },
      hits(index) {
        const x = ((index % grid.width) + 0.5) / grid.scaleX,
          y = (Math.floor(index / grid.width) + 0.5) / grid.scaleY;
        return samplers.flatMap((sample) => sample(x, y));
      }
    };
  };
}
