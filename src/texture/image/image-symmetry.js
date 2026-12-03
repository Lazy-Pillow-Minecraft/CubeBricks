// Pixel centres are transformed about the original texture's centre, after a
// tiled sample is mapped back to that texture. Reflecting each covered pixel
// also keeps even brush diameters and antialiased edges exactly symmetric.
export function createImageSymmetry(project, width, height) {
  if (project?.formatId !== 'image') return null;
  const settings = project.formatData?.imageEditor || {};
  const mirrorX = Boolean(settings.symmetryX),
    mirrorY = Boolean(settings.symmetryY);
  const radial = Boolean(settings.symmetryRadial);
  if (!mirrorX && !mirrorY && !radial) return null;
  const transforms = [],
    keys = new Set();
  const rotations = [
    [1, 0, 0, 1, 0, 0],
    [0, 1, -1, 0, 1, 0],
    [-1, 0, 0, -1, 1, 1],
    [0, -1, 1, 0, 0, 1]
  ];
  for (const [a, b, c, d, e, f] of rotations.slice(0, radial ? 4 : 1)) {
    for (let flipY = 0; flipY <= Number(mirrorY); flipY++)
      for (let flipX = 0; flipX <= Number(mirrorX); flipX++) {
        const sx = flipX ? -1 : 1,
          sy = flipY ? -1 : 1;
        const matrix = [sx * a, sy * b, sx * c, sy * d, flipX ? 1 - e : e, flipY ? 1 - f : f];
        const key = matrix.join(',');
        if (!keys.has(key)) {
          keys.add(key);
          transforms.push(matrix);
        }
      }
  }
  return (x, y) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return [];
    const u = (x + 0.5) / width,
      v = (y + 0.5) / height;
    const points = [],
      seen = new Set();
    for (const [a, b, c, d, e, f] of transforms) {
      const px = Math.max(0, Math.min(width - 1, Math.floor((a * u + c * v + e) * width)));
      const py = Math.max(0, Math.min(height - 1, Math.floor((b * u + d * v + f) * height)));
      const key = py * width + px;
      if (!seen.has(key)) {
        seen.add(key);
        points.push([px, py]);
      }
    }
    return points;
  };
}
