import { cross3, dot3, normalize3 } from '../../utils/math/vector3.js';

// Keep the visible hover enlargement in styles.css and the envelope together.
export const ROTATION_HANDLE_HOVER_SCALE = 1.28;

export function rotationHandlePolygon(handle, scale = 1) {
  const tangent = [handle.tangentX, handle.tangentY],
    normal = [-tangent[1], tangent[0]];
  return [
    { x: handle.x - tangent[0] * 15 * scale, y: handle.y - tangent[1] * 15 * scale },
    { x: handle.x + normal[0] * 5 * scale, y: handle.y + normal[1] * 5 * scale },
    { x: handle.x + tangent[0] * 15 * scale, y: handle.y + tangent[1] * 15 * scale },
    { x: handle.x - normal[0] * 5 * scale, y: handle.y - normal[1] * 5 * scale }
  ];
}

// Project the true tangent circle of the gizmo's world-space sphere. Away from
// the camera target its silhouette is shifted and elliptical, not a larger
// screen-space circle centered on the pivot.
export function rotationSphereOutline({ origin, radius, camera, center, worldPerPixel, rings, projectPoint }) {
  const perspective = camera.projection === 'perspective';
  const toEye = camera.eye.map((value, axis) => value - origin[axis]),
    distance = Math.max(1e-8, Math.hypot(...toEye));
  let sphereRadius = radius + worldPerPixel * 2;
  for (const ring of rings)
    if (ring.handle) {
      for (const point of rotationHandlePolygon(ring.handle, ROTATION_HANDLE_HOVER_SCALE)) {
        const dx = (point.x - center.x) * worldPerPixel,
          dy = (center.y - point.y) * worldPerPixel;
        const world = origin.map((value, axis) => value + camera.right[axis] * dx + camera.up[axis] * dy);
        const required = perspective
          ? Math.hypot(...cross3(toEye, normalize3(world.map((value, axis) => value - camera.eye[axis]))))
          : Math.hypot(dx, dy);
        if (Number.isFinite(required)) sphereRadius = Math.max(sphereRadius, required + worldPerPixel * 2);
      }
    }
  return projectSphereSilhouette({ origin, radius: sphereRadius, camera, projectPoint });
}

// Shared by the rotation envelope and selected ball-joint rings. Projecting
// the sphere's tangent circle preserves the off-axis perspective ellipse and
// its shifted centre instead of drawing a flat circle around the pivot.
export function projectSphereSilhouette({ origin, radius, camera, projectPoint, segments = 96 }) {
  const perspective = camera.projection === 'perspective';
  const toEye = origin.map((value, axis) => camera.eye[axis] - value);
  const distance = Math.max(1e-8, Math.hypot(...toEye));
  let sphereRadius = radius;
  const normal = perspective ? normalize3(toEye) : camera.forward.map((value) => -value);
  const u = normalize3(camera.right.map((value, axis) => value - normal[axis] * dot3(camera.right, normal)));
  const v = normalize3(cross3(normal, u));
  // A normal visible gizmo is much smaller than its distance to the eye.
  // Clamp the degenerate camera-inside-sphere case to keep projection finite.
  if (perspective) sphereRadius = Math.min(sphereRadius, distance * 0.98);
  const offset = perspective ? (sphereRadius * sphereRadius) / distance : 0;
  const circleRadius = perspective ? sphereRadius * Math.sqrt(1 - (sphereRadius / distance) ** 2) : sphereRadius;
  const circleCenter = origin.map((value, axis) => value + normal[axis] * offset);
  return Array.from({ length: segments + 1 }, (_, step) => {
    const angle = (step / segments) * Math.PI * 2;
    return projectPoint(
      circleCenter.map((value, axis) => value + circleRadius * (u[axis] * Math.cos(angle) + v[axis] * Math.sin(angle)))
    );
  });
}
