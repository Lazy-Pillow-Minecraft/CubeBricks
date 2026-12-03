// Display coordinates remain unwrapped until each brush pixel is sampled.
// Mapping stroke centres first would join opposite texture edges with a line.
export function imageTiling(project) {
  return project?.formatId === 'image' && project.formatData?.imageEditor?.tiled === true;
}

export function imageTileTurns(project, column, row) {
  if (!imageTiling(project) || !project.formatData.imageEditor.rotated || (!column && !row)) return 0;
  // Four cardinal neighbours: north 0°, east 90°, south 180°, west 270°.
  if (!column) return row < 0 ? 0 : 2;
  if (!row) return column > 0 ? 1 : 3;
  return (column + row + 4) % 4;
}

// Use the same normalized quarter turns for the viewport and PNG previews,
// including rectangular textures fitted into equal-sized neighbouring cells.
export function drawImageTile(context, sources, x, y, width, height, turns) {
  context.save();
  context.translate(x, y);
  context.scale(width, height);
  if (turns === 1) context.transform(0, 1, -1, 0, 1, 0);
  else if (turns === 2) context.transform(-1, 0, 0, -1, 1, 1);
  else if (turns === 3) context.transform(0, -1, 1, 0, 0, 1);
  for (const source of sources) context.drawImage(source, 0, 0, 1, 1);
  context.restore();
}

export function imagePaintBounds(project, width, height) {
  return imageTiling(project)
    ? { minX: -width, minY: -height, maxX: width * 2, maxY: height * 2 }
    : { minX: 0, minY: 0, maxX: width, maxY: height };
}

export function imagePointInside(project, point, width, height) {
  const b = imagePaintBounds(project, width, height);
  return point[0] >= b.minX && point[1] >= b.minY && point[0] < b.maxX && point[1] < b.maxY;
}

export function imageSourcePoint(project, point, width, height) {
  if (!imagePointInside(project, point, width, height)) return null;
  const column = Math.floor(point[0] / width),
    row = Math.floor(point[1] / height);
  const u = (point[0] - column * width + 0.5) / width;
  const v = (point[1] - row * height + 0.5) / height;
  const turns = imageTileTurns(project, column, row);
  const [x, y] = turns === 1 ? [v, 1 - u] : turns === 2 ? [1 - u, 1 - v] : turns === 3 ? [1 - v, u] : [u, v];
  // Normalized rotation also fits rectangular textures into equal preview cells.
  return [
    Math.max(0, Math.min(width - 1, Math.floor(x * width))),
    Math.max(0, Math.min(height - 1, Math.floor(y * height)))
  ];
}

// Continuous coordinates for selection handles. A gesture keeps the tile it
// started on, allowing its handles to leave that tile without a modulo jump.
export function imageTileAt(project, point, width, height) {
  return imageTiling(project) ? [Math.floor(point[0] / width), Math.floor(point[1] / height)] : [0, 0];
}

export function imageSourceUv(project, point, width, height, tile) {
  if (!imageTiling(project)) return point;
  const [column, row] = tile,
    u = point[0] / width - column,
    v = point[1] / height - row;
  const turns = imageTileTurns(project, column, row);
  const [x, y] = turns === 1 ? [v, 1 - u] : turns === 2 ? [1 - u, 1 - v] : turns === 3 ? [1 - v, u] : [u, v];
  return [x * width, y * height];
}

export function imageDisplayUv(project, point, width, height, tile) {
  if (!imageTiling(project)) return point;
  const [column, row] = tile,
    u = point[0] / width,
    v = point[1] / height;
  const turns = imageTileTurns(project, column, row);
  const [x, y] = turns === 1 ? [1 - v, u] : turns === 2 ? [1 - u, 1 - v] : turns === 3 ? [v, 1 - u] : [u, v];
  return [(x + column) * width, (y + row) * height];
}
