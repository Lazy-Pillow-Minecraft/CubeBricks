import { add, mul, unit, planeBasis, transform } from './math.js';

export function sampleEmission(components, expr, random, bounds = null) {
  const entry = Object.entries(components).find(([key]) => key.startsWith('minecraft:emitter_shape_'));
  const type = entry?.[0].slice('minecraft:emitter_shape_'.length) || 'point',
    shape = entry?.[1] || {};
  let offset = expr.vector(shape.offset),
    p = [0, 0, 0];
  if (type === 'sphere') {
    const y = 2 * random() - 1,
      a = random() * 2 * Math.PI,
      r = Math.sqrt(1 - y * y);
    p = mul(
      [r * Math.cos(a), y, r * Math.sin(a)],
      Math.abs(expr.number(shape.radius, 1)) * (shape.surface_only ? 1 : Math.cbrt(random()))
    );
  } else if (type === 'disc') {
    const normal =
      typeof shape.plane_normal === 'string'
        ? [0, 1, 2].map((i) => Number('xyz'[i] === shape.plane_normal))
        : expr.vector(shape.plane_normal, [0, 1, 0]);
    const r = Math.abs(expr.number(shape.radius, 1)) * (shape.surface_only ? 1 : Math.sqrt(random())),
      a = random() * 2 * Math.PI;
    p = transform(planeBasis(normal), [r * Math.cos(a), r * Math.sin(a), 0]);
  } else if (type === 'box' || type === 'entity_aabb') {
    const half = type === 'entity_aabb' ? bounds?.half || [0, 0, 0] : expr.vector(shape.half_dimensions).map(Math.abs);
    if (type === 'entity_aabb') offset = add(offset, bounds?.center || [0, 0, 0]);
    p = half.map((h) => (2 * random() - 1) * h);
    if (shape.surface_only) {
      const areas = [half[1] * half[2], half[0] * half[2], half[0] * half[1]];
      let v = random() * areas.reduce((a, b) => a + b, 0),
        axis = 0;
      while (axis < 2 && v > areas[axis]) v -= areas[axis++];
      p[axis] = half[axis] * (random() < 0.5 ? -1 : 1);
    }
  }
  const direction = Array.isArray(shape.direction)
    ? unit(expr.vector(shape.direction), [0, 0, 0])
    : ['point', 'custom'].includes(type)
      ? [0, 0, 0]
      : mul(unit(p), shape.direction === 'inwards' ? -1 : 1);
  return { position: add(p, offset), direction };
}
