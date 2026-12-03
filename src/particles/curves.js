import { clamp } from './math.js';

const lerp = (a, b, t) => a + (b - a) * t;
const bezier = (a, b, c, d, t) => (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c + t ** 3 * d;

export function particleCurve(curve, evaluate) {
  const input = evaluate(curve.input ?? 0);
  if (curve.type === 'bezier_chain') {
    const nodes = Object.entries(curve.nodes || {})
      .map(([x, node]) => ({ x: Number(x), ...node }))
      .filter((n) => Number.isFinite(n.x))
      .sort((a, b) => a.x - b.x);
    if (!nodes.length) return 0;
    if (input <= nodes[0].x) return evaluate(nodes[0].left_value ?? nodes[0].value ?? 0);
    if (input >= nodes.at(-1).x) return evaluate(nodes.at(-1).right_value ?? nodes.at(-1).value ?? 0);
    const right = nodes.findIndex((n) => n.x > input),
      a = nodes[right - 1],
      b = nodes[right];
    const span = b.x - a.x,
      t = (input - a.x) / span;
    const av = evaluate(a.right_value ?? a.value ?? 0),
      bv = evaluate(b.left_value ?? b.value ?? 0);
    return bezier(
      av,
      av + (evaluate(a.right_slope ?? a.slope ?? 0) * span) / 3,
      bv - (evaluate(b.left_slope ?? b.slope ?? 0) * span) / 3,
      bv,
      t
    );
  }
  const n = (curve.nodes || []).map((value) => evaluate(value));
  if (!n.length) return 0;
  const t = clamp(input / (evaluate(curve.horizontal_range ?? 1) || 1));
  if (curve.type === 'bezier' && n.length >= 4) return bezier(...n.slice(0, 4), t);
  if (curve.type === 'catmull_rom' && n.length >= 4) {
    const p = t * (n.length - 3),
      i = Math.min(n.length - 4, Math.floor(p)),
      f = p - i;
    const [a, b, c, d] = n.slice(i, i + 4);
    return 0.5 * (2 * b + (-a + c) * f + (2 * a - 5 * b + 4 * c - d) * f * f + (-a + 3 * b - 3 * c + d) * f ** 3);
  }
  const p = t * (n.length - 1),
    i = Math.min(n.length - 1, Math.floor(p));
  return lerp(n[i], n[Math.min(i + 1, n.length - 1)], p - i);
}
