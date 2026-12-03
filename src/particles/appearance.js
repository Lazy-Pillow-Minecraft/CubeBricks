import { clamp } from './math.js';

function color(value, expr) {
  if (typeof value === 'string' && /^#[a-f0-9]{6}([a-f0-9]{2})?$/i.test(value)) {
    const hex = value.slice(1),
      rgba = hex.length === 8 ? hex.slice(2) + hex.slice(0, 2) : hex + 'ff';
    return [0, 2, 4, 6].map((i) => parseInt(rgba.slice(i, i + 2), 16) / 255);
  }
  return expr.vector(value, [1, 1, 1, 1]).map((v) => clamp(v));
}

export function particleAppearance(components, particle, expr) {
  const billboard = components['minecraft:particle_appearance_billboard'];
  if (!billboard) return null;
  const uv = billboard.uv || {},
    flip = uv.flipbook;
  let start = expr.vector(uv.uv, [0, 0]),
    size = expr.vector(uv.uv_size, [1, 1]);
  if (flip) {
    const count = Math.max(1, Math.floor(expr.number(flip.max_frame, 1)));
    const progress = flip.stretch_to_lifetime
      ? (particle.age / Math.max(1e-9, particle.lifetime)) * count
      : particle.age * expr.number(flip.frames_per_second, 1);
    const frame = flip.loop ? Math.floor(progress) % count : Math.min(count - 1, Math.floor(progress));
    start = expr.vector(flip.base_UV, [0, 0]).map((v, i) => v + frame * expr.number(flip.step_UV?.[i]));
    size = expr.vector(flip.size_UV, [1, 1]);
  }
  const width = Math.max(1, uv.texture_width || uv.texturewidth || 1),
    height = Math.max(1, uv.texture_height || uv.textureheight || 1);
  let tint = components['minecraft:particle_appearance_tinting']?.color ?? [1, 1, 1, 1],
    rgba;
  if (tint && typeof tint === 'object' && !Array.isArray(tint) && tint.gradient) {
    const entries = Array.isArray(tint.gradient)
      ? tint.gradient.map((c, i, all) => [i / Math.max(1, all.length - 1), c])
      : Object.entries(tint.gradient)
          .map(([v, c]) => [Number(v), c])
          .filter(([v]) => Number.isFinite(v))
          .sort((a, b) => a[0] - b[0]);
    const t = expr.number(tint.interpolant);
    const right = entries.findIndex(([v]) => v >= t);
    if (right <= 0) rgba = color((right < 0 ? entries.at(-1) : entries[0])?.[1], expr);
    else {
      const [av, ac] = entries[right - 1],
        [bv, bc] = entries[right],
        a = color(ac, expr),
        b = color(bc, expr);
      rgba = a.map((v, i) => v + (b[i] - v) * clamp((t - av) / (bv - av || 1)));
    }
  } else rgba = color(tint, expr);
  return {
    size: expr.vector(billboard.size, [1, 1]),
    color: rgba,
    mode: billboard.facing_camera_mode || billboard.face_camera_mode || 'rotate_xyz',
    uv: [start[0] / width, start[1] / height, (start[0] + size[0]) / width, (start[1] + size[1]) / height]
  };
}
