import { dot, subtract, transform } from './viewport-math.js';
import { pushVertex } from './vertex-data.js';

const mix = (a, b, t) => a.map((n, axis) => n + (b[axis] - n) * t);

// Clip before expanding: a contour can cross the eye/near plane when the
// camera is inside a large or thin model. Projecting it first is unbounded.
function clipSegment(a, b, marginX, marginY) {
  let first = 0,
    last = 1;
  for (const [axis, extent] of [
    [0, 1 + marginX],
    [1, 1 + marginY],
    [2, 1]
  ])
    for (const sign of [-1, 1]) {
      const start = extent * a[3] + sign * a[axis],
        end = extent * b[3] + sign * b[axis];
      if (start < 0 && end < 0) return null;
      if (start < 0) first = Math.max(first, start / (start - end));
      else if (end < 0) last = Math.min(last, start / (start - end));
      if (first > last) return null;
    }
  return [first, last];
}

// Expand width directly in homogeneous clip space. XY never goes through a
// ray/plane intersection, so only a bounded screen band reaches WebGL, even
// at the face horizon. Surface intersections supply depth only for occlusion.
// Retain the 12-float vertex layout: normal.x carries clip W for the renderer's
// clipSpaceVertices path, which bypasses world/model projection entirely.
export function screenLineVertices(lines, camera, viewport, matrix) {
  const vertices = [];
  if (!(viewport.width > 0 && viewport.height > 0)) return vertices;
  const targetDepth = dot(subtract(camera.target, camera.eye), camera.forward);
  for (const line of lines) {
    if (!(line.width > 0) || !Number.isFinite(line.width) || ![...line.start, ...line.end].every(Number.isFinite))
      continue;
    const original = [line.start, line.end].map((point) => transform(matrix, [...point, 1]));
    if (!original.flat().every(Number.isFinite)) continue;
    const range = clipSegment(...original, line.width / viewport.width, line.width / viewport.height);
    if (!range) continue;
    const points = range.map((t) => mix(line.start, line.end, t));
    const clips = range.map((t) => mix(original[0], original[1], t));
    if (clips.some((clip) => !(clip[3] > 0))) continue;
    const [a, b] = clips.map((clip) => [clip[0] / clip[3], clip[1] / clip[3]]);
    const dx = (b[0] - a[0]) * viewport.width,
      dy = (b[1] - a[1]) * viewport.height;
    const length = Math.hypot(dx, dy);
    if (!Number.isFinite(length) || length < 1e-6) continue;
    const nx = dy / length,
      ny = -dx / length;
    const side = camera.right.map((n, axis) => n * nx + camera.up[axis] * ny);
    let onSurface = Boolean(line.normal) && targetDepth > 0;
    const depths = points.map((point) => {
      if (!onSurface) return null;
      const depth = dot(subtract(point, camera.eye), camera.forward);
      const units =
        (camera.worldPerPixel * (camera.projection === 'perspective' ? depth / targetDepth : 1) * line.width) / 2;
      return [-1, 1].map((sign) => {
        const shifted = point.map((n, axis) => n + side[axis] * units * sign);
        const direction = camera.projection === 'perspective' ? subtract(shifted, camera.eye) : camera.forward;
        const denominator = dot(direction, line.normal);
        if (Math.abs(denominator) < 1e-10) {
          onSurface = false;
          return null;
        }
        const distance = dot(subtract(point, shifted), line.normal) / denominator;
        const corner = shifted.map((n, axis) => n + direction[axis] * distance);
        const clip = transform(matrix, [...corner, 1]);
        if (
          !clip.every(Number.isFinite) ||
          clip[3] <= 0 ||
          Math.abs(clip[2]) > clip[3] ||
          Math.hypot(...subtract(corner, point)) > Math.abs(units) * 64
        ) {
          onSurface = false;
          return null;
        }
        return clip;
      });
    });
    const corners = clips.flatMap((clip, index) =>
      [-1, 1].map((sign, sideIndex) => {
        // Reject an unsafe depth plane for the entire segment, not one corner.
        // Only depth changes; screen geometry is identical in both cases.
        const depth = onSurface ? depths[index][sideIndex] : clip;
        return [
          (clip[0] / clip[3] + ((nx * line.width) / viewport.width) * sign) * depth[3],
          (clip[1] / clip[3] + ((ny * line.width) / viewport.height) * sign) * depth[3],
          depth[2],
          depth[3]
        ];
      })
    );
    for (const index of [0, 1, 2, 1, 3, 2]) {
      const corner = corners[index];
      pushVertex(vertices, corner, line.color || [1, 1, 1, 1], [corner[3], 0, 0]);
    }
  }
  return vertices;
}
