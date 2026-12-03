import { rotateVector } from '../utils/math/rotation.js';
import { animationGroupPoint, animationGroupDirection } from '../animation/model.js';
import { projectSizeBounds } from '../common/core/format-constraints.js';
import { nativePoint, editorDirection, unit, sub, add, IDENTITY } from './math.js';

// Locator positions are geometry coordinates in CB; group chains run from the
// root down. Never apply a bone transform twice to the locator's origin.
export function particleAttachment(project, locatorName, poses = null) {
  if (!locatorName) return { position: [0, 0, 0], basis: IDENTITY };
  const locator = project.elements.find((node) => node.type === 'locator' && node.name === locatorName);
  if (!locator) return null;
  const chain = project
    .getGroupChain(locator.uid)
    .map((group) => (poses ? { ...group, _animationPose: poses.get(group.uid) } : group))
    .reverse();
  let position = locator.position || [0, 0, 0];
  for (const group of chain) position = animationGroupPoint(position, group);
  const basis = IDENTITY.map((axis) => {
    let vector = rotateVector(editorDirection(axis), locator.rotation || [0, 0, 0]);
    for (const group of chain) vector = animationGroupDirection(vector, group);
    return unit(editorDirection(vector));
  });
  return { position: nativePoint(position), basis };
}

export function particleModelBounds(project, worldVertices) {
  const bounds = worldVertices ? null : projectSizeBounds(project, { includeModifiers: false });
  const points = worldVertices || (bounds ? [bounds.min, bounds.max] : []);
  if (!points.length) return null;
  const min = [Infinity, Infinity, Infinity],
    max = [-Infinity, -Infinity, -Infinity];
  for (const point of points) {
    const native = nativePoint(point);
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i], native[i]);
      max[i] = Math.max(max[i], native[i]);
    }
  }
  return { center: mulHalf(add(min, max)), half: mulHalf(sub(max, min)) };
}
const mulHalf = (v) => v.map((n) => n / 2);
