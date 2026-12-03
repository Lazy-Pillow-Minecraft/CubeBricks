import { facePixelFrame } from './brush-footprint.js';
import { dot3 } from '../utils/math/vector3.js';

// Cursor anchors are transient input state, never model data or history. Each
// project keeps its last completed endpoint. A 3D endpoint also retains its UV
// pixel, so the texture view can use it without inventing a face for 2D input.
const endpoints = new WeakMap();

export function sceneBrushHitKey(hit) {
  return hit?.faceName
    ? `${hit.uid}::${hit.cubeUid || hit.uid}::${hit.cubeIndex ?? ''}` +
        `::${hit.faceName}::${hit.instanceKey || 'source'}`
    : '';
}

export function rememberTextureBrushEnd(project, asset, point, canvas) {
  if (!point) return;
  endpoints.set(project, { assetUid: asset._uid, pixel: [...point], width: canvas.width, height: canvas.height });
}

export function textureBrushConnection(project, asset, canvas) {
  const end = endpoints.get(project);
  return end?.assetUid === asset._uid && end.width === canvas.width && end.height === canvas.height ? end.pixel : null;
}

function faceCoordinates(hit) {
  const points = hit?.facePoints;
  if (points?.length !== 4 || !hit.point) return null;
  const u = points[1].map((n, i) => n - points[0][i]),
    v = points[2].map((n, i) => n - points[0][i]);
  const offset = hit.point.map((n, i) => n - points[0][i]);
  const uu = dot3(u, u),
    uv = dot3(u, v),
    vv = dot3(v, v),
    determinant = uu * vv - uv * uv;
  if (Math.abs(determinant) < 1e-12) return null;
  return [
    (dot3(offset, u) * vv - dot3(offset, v) * uv) / determinant,
    (dot3(offset, v) * uu - dot3(offset, u) * uv) / determinant
  ];
}

export function rememberSceneBrushEnd(project, hit, assetUid, pixel = null, canvas = null) {
  const coordinates = faceCoordinates(hit);
  if (coordinates)
    endpoints.set(project, {
      key: sceneBrushHitKey(hit),
      assetUid,
      coordinates,
      pixel: pixel && [...pixel],
      width: canvas?.width,
      height: canvas?.height
    });
}

export function sceneBrushConnection(project, hit, assetUid) {
  const end = endpoints.get(project);
  if (!end || end.key !== sceneBrushHitKey(hit) || end.assetUid !== assetUid || hit.facePoints?.length !== 4)
    return null;
  const [u, v] = end.coordinates,
    [a, b, c] = hit.facePoints;
  return { ...hit, point: a.map((n, i) => n + (b[i] - n) * u + (c[i] - n) * v) };
}

export function brushFacePixelCenter(hit, target, canvas, projection) {
  const point = projection.facePaintUvPoint(hit, target, canvas, false);
  if (!point || hit.facePoints?.length !== 4) return null;
  const uv = hit.facePoints.map((point) => projection.facePaintUvContinuous({ ...hit, point }, target, canvas));
  const frame = facePixelFrame(uv, hit.facePoints, hit.normal);
  return frame && { hit: { ...hit, point: frame.point(point[0] + 0.5, point[1] + 0.5, false) }, pixel: point, frame };
}
