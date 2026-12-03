// Particle simulation uses Bedrock blocks and axes. Convert to editor pixels
// only at the attachment/render boundary (Bedrock X is reflected by CB).
export const add = (a, b) => a.map((v, i) => v + b[i]);
export const sub = (a, b) => a.map((v, i) => v - b[i]);
export const mul = (a, s) => a.map((v) => v * s);
export const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const length = (a) => Math.hypot(...a);
export const unit = (a, fallback = [0, 1, 0]) => (length(a) > 1e-9 ? mul(a, 1 / length(a)) : [...fallback]);
export const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const IDENTITY = Object.freeze([
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1]
]);
export const transform = (basis, v) => [0, 1, 2].map((i) => basis.reduce((s, axis, j) => s + axis[i] * v[j], 0));
export const inverse = (basis, v) => basis.map((axis) => dot(axis, v));
export const editorPoint = (v) => [-16 * v[0], 16 * v[1], 16 * v[2]];
export const nativePoint = (v) => [-v[0] / 16, v[1] / 16, v[2] / 16];
export const editorDirection = (v) => [-v[0], v[1], v[2]];
export function randomSource(seed = 1) {
  let state = 2166136261;
  for (const char of String(seed)) state = Math.imul(state ^ char.charCodeAt(0), 16777619);
  return () => {
    state += 0x6d2b79f5;
    let n = Math.imul(state ^ (state >>> 15), 1 | state);
    n ^= n + Math.imul(n ^ (n >>> 7), 61 | n);
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
}

export function planeBasis(normal) {
  const n = unit(normal);
  const x = unit(cross(Math.abs(n[1]) < 0.999 ? [0, 1, 0] : [0, 0, 1], n), [1, 0, 0]);
  return [x, unit(cross(n, x)), n];
}
