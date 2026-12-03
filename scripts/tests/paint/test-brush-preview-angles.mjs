import assert from 'node:assert/strict';
import { screenLineVertices } from '../../../src/render/screen-line-geometry.js';
import { buildCameraState, projectScreenPoint, transform } from '../../../src/render/viewport-math.js';

const viewport = { width: 1024, height: 768 };
let cases = 0;
for (const projection of ['perspective', 'orthographic'])
  for (const zoom of [0.25, 1, 16])
    for (const pitch of [0, 0.2, 1.5])
      for (const offset of [-0.02, -0.001, -0.0001, -0.000001, 0, 0.000001, 0.0001, 0.001, 0.02]) {
        const camera = buildCameraState(
          { projection, zoom, yaw: Math.PI / 2 + offset, pitch, panX: 0, panY: 0, target: [0, 0, 0] },
          viewport.width / viewport.height,
          viewport.width,
          viewport.height
        );
        const line = { start: [-1, 0, 0], end: [1, 1, 0], normal: [0, 0, 1], width: 2 };
        const a = projectScreenPoint(line.start, camera.matrix, viewport.width, viewport.height);
        const b = projectScreenPoint(line.end, camera.matrix, viewport.width, viewport.height);
        const vertices = screenLineVertices([line], camera, viewport, camera.matrix);
        assert.equal(
          vertices.length,
          72,
          `${projection}/${zoom}/${pitch}/${offset}: edge-on lines retain a bounded visible band`
        );
        const length = Math.hypot(b.x - a.x, b.y - a.y),
          nx = -(b.y - a.y) / length,
          ny = (b.x - a.x) / length;
        // Include the actual Float32 clip-space upload consumed by the GPU.
        const uploaded = new Float32Array(vertices);
        for (let index = 0; index < 6; index++) {
          const offset = index * 12,
            w = uploaded[offset + 7];
          const screen = {
            x: ((uploaded[offset] / w + 1) * viewport.width) / 2,
            y: ((1 - uploaded[offset + 1] / w) * viewport.height) / 2
          };
          assert(
            w > 0 && Math.abs(uploaded[offset + 2] / w) <= 1.000001,
            'helper clip vertices remain inside the visible depth range'
          );
          const distance = (screen.x - a.x) * nx + (screen.y - a.y) * ny;
          assert(
            Math.abs(Math.abs(distance) - 1) < 0.03,
            `${projection}/${zoom}/${pitch}: each rendered corner remains on the two-pixel band`
          );
          assert(
            screen.x >= -3 && screen.x <= viewport.width + 3 && screen.y >= -3 && screen.y <= viewport.height + 3,
            'clipping bounds every uploaded helper vertex to the viewport'
          );
        }
        cases++;
      }
// Off-axis positions, near/eye-plane crossings and large world coordinates
// were absent from the original centred-angle regression. Verify the actual
// uploaded band independently using the homogeneous source-line equation.
let seed = 17,
  clipped = 0;
const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
for (let index = 0; index < 6000; index++) {
  const projection = index % 3 ? 'perspective' : 'orthographic';
  const camera = buildCameraState(
    {
      projection,
      zoom: 2 ** (random() * 12 - 4),
      yaw: random() * 7,
      pitch: random() * 3 - 1.5,
      target: [random() * 32, random() * 32, random() * 32],
      panX: random() * 2000 - 1000,
      panY: random() * 2000 - 1000
    },
    viewport.width / viewport.height,
    viewport.width,
    viewport.height
  );
  const depth = 2 ** (random() * 18 - 10),
    side = (random() - 0.5) * depth * 2;
  const start = camera.eye.map((n, axis) => n + camera.forward[axis] * depth + camera.right[axis] * side);
  const end = start.map((n) => n + (random() - 0.5) * 8);
  const line = { start, end, width: 2, normal: [random() - 0.5, random() - 0.5, random() - 0.5] };
  const uploaded = new Float32Array(screenLineVertices([line], camera, viewport, camera.matrix));
  const [p, q] = [start, end].map((point) => {
    const clip = transform(camera.matrix, [...point, 1]);
    return [((clip[0] + clip[3]) * viewport.width) / 2, ((clip[3] - clip[1]) * viewport.height) / 2, clip[3]];
  });
  const equation = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
  const length = Math.hypot(equation[0], equation[1]);
  for (let offset = 0; offset < uploaded.length; offset += 12) {
    const w = uploaded[offset + 7],
      x = ((uploaded[offset] / w + 1) * viewport.width) / 2;
    const y = ((1 - uploaded[offset + 1] / w) * viewport.height) / 2;
    assert(w > 0 && Number.isFinite(x) && Number.isFinite(y));
    assert(
      x >= -3 && x <= viewport.width + 3 && y >= -3 && y <= viewport.height + 3,
      'off-axis upload remains bounded'
    );
    assert(Math.abs(uploaded[offset + 2] / w) <= 1.000001, 'near and far planes are clipped before expansion');
    assert(
      Math.abs(Math.abs((equation[0] * x + equation[1] * y + equation[2]) / length) - 1) < 0.03,
      'off-axis, near-plane and translated contours retain exact pixel width'
    );
  }
  if (uploaded.length) clipped++;
}
const camera = buildCameraState(
  { projection: 'perspective', zoom: 1, yaw: 0, pitch: 0, panX: 0, panY: 0, target: [0, 0, 0] },
  viewport.width / viewport.height,
  viewport.width,
  viewport.height
);
assert.equal(
  screenLineVertices([{ start: [-1, 0, 43], end: [1, 0, 40], width: 2 }], camera, viewport, camera.matrix).length,
  72,
  'a contour crossing the camera is clipped to its visible portion rather than discarded or projected behind the eye'
);
assert.equal(
  screenLineVertices([{ start: [-1, 0, 43], end: [1, 0, 44], width: 2 }], camera, viewport, camera.matrix).length,
  0,
  'a contour entirely behind the camera does not enter the draw buffer'
);
console.log(
  `Brush preview angle regression: ${cases} grazing/zoom cases and 6000 off-axis/depth cases (${clipped} visible) passed.`
);
