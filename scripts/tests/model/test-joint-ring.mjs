import assert from 'node:assert/strict';
import { buildCameraState, projectScreenPoint } from '../../../src/render/viewport-math.js';
import { projectSphereSilhouette } from '../../../src/screen/gizmo/gizmo-rotation.js';
import { jointSelectionRing, JOINT_RING_GAP, JOINT_RING_STROKE } from '../../../src/screen/gizmo/gizmo-joint-ring.js';

const width = 900,
  height = 700,
  radius = 0.75;
function segmentDistance(point, a, b) {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    length2 = dx * dx + dy * dy;
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / length2));
  return Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy);
}
let cases = 0,
  sawPerspectiveEllipse = false;
for (const projection of ['orthographic', 'perspective'])
  for (const zoom of [0.4, 1, 2])
    for (const origin of [
      [0, 0, 0],
      [8, 3, 2],
      [-10, -2, 4]
    ]) {
      const camera = buildCameraState(
        { projection, yaw: 0.6, pitch: 0.3, zoom, target: [0, 0, 0], panX: 0, panY: 0 },
        width / height,
        width,
        height
      );
      const projectPoint = (point) => projectScreenPoint(point, camera.matrix, width, height);
      const silhouette = projectSphereSilhouette({ origin, radius, camera, projectPoint, segments: 192 });
      const ring = jointSelectionRing({ origin, radius, camera, projectPoint });
      assert.equal(ring.length, 193);
      assert.ok(ring.every((point) => Number.isFinite(point.x) && Number.isFinite(point.y)));
      for (const point of ring.slice(0, -1)) {
        const distance = Math.min(
          ...silhouette.slice(0, -1).map((a, index) => segmentDistance(point, a, silhouette[index + 1]))
        );
        assert.ok(
          Math.abs(distance - JOINT_RING_STROKE / 2 - JOINT_RING_GAP) < 0.08,
          `${projection}/${zoom}/${origin}: inner ring gap=${distance - JOINT_RING_STROKE / 2}`
        );
      }
      if (projection === 'perspective') {
        const center = projectPoint(origin),
          distances = ring.map((point) => Math.hypot(point.x - center.x, point.y - center.y));
        sawPerspectiveEllipse ||= Math.max(...distances) - Math.min(...distances) > 1;
      }
      cases++;
    }
assert.ok(sawPerspectiveEllipse, 'off-centre perspective does not become a flat circle around the pivot');
console.log(
  `Selected joint ring: ${cases} orthographic/perspective positions and zoom levels keep a 10px inner gap with a 3px stroke.`
);
