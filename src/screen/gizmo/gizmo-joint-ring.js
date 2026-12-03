import { projectSphereSilhouette } from './gizmo-rotation.js';

export const JOINT_RING_GAP = 10;
export const JOINT_RING_STROKE = 3;

// Offset after projection so the gap is measured in screen pixels even as
// the ball changes size or becomes an off-centre perspective ellipse.
export function offsetProjectedOutline(points, distance) {
  if (
    points.length < 4 ||
    points.some((point) => point.behind || !Number.isFinite(point.x) || !Number.isFinite(point.y))
  )
    return [];
  const loop = points.slice(0, -1),
    origin = loop[0];
  const area = loop.reduce((sum, point, index) => {
    const next = loop[(index + 1) % loop.length];
    return sum + (point.x - origin.x) * (next.y - origin.y) - (next.x - origin.x) * (point.y - origin.y);
  }, 0);
  if (Math.abs(area) < 1e-12) return [];
  const orientation = Math.sign(area);
  const result = loop.map((point, index) => {
    const previous = loop[(index + loop.length - 1) % loop.length],
      next = loop[(index + 1) % loop.length];
    const normal = (a, b) => {
      const dx = b.x - a.x,
        dy = b.y - a.y,
        length = Math.max(1e-12, Math.hypot(dx, dy));
      return [(orientation * dy) / length, (-orientation * dx) / length];
    };
    const before = normal(previous, point),
      after = normal(point, next);
    const sum = [before[0] + after[0], before[1] + after[1]],
      length = Math.hypot(...sum);
    const direction = length > 1e-12 ? sum.map((value) => value / length) : after;
    const miter = distance / Math.max(0.01, direction[0] * after[0] + direction[1] * after[1]);
    return { ...point, x: point.x + direction[0] * miter, y: point.y + direction[1] * miter };
  });
  return [...result, result[0]];
}

export function jointSelectionRing({ origin, radius, camera, projectPoint }) {
  const silhouette = projectSphereSilhouette({ origin, radius, camera, projectPoint, segments: 192 });
  // The inner edge of the 3px stroke, rather than its centreline, starts 10px
  // outside the ball's projected outer contour.
  return offsetProjectedOutline(silhouette, JOINT_RING_GAP + JOINT_RING_STROKE / 2);
}
