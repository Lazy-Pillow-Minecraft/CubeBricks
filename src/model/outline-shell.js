import { matrixMultiply, matrixTranspose, matrixVector } from './transform-math.js';

const axes = [0, 1, 2];
const directions = [
  ['west', 'east'],
  ['down', 'up'],
  ['north', 'south']
];
const epsilon = 1e-7;
const snap = (value) => Math.round(value / epsilon) * epsilon;
const otherAxes = (axis) => axes.filter((component) => component !== axis);

function orientationKey(matrix) {
  return matrixTranspose(matrix)
    .map((axis) => {
      const sign = Math.sign(axis.find((value) => Math.abs(value) > epsilon));
      return axis.map((value) => snap(value * sign)).join(',');
    })
    .sort()
    .join(';');
}

function prepareBoxes(sources, thickness) {
  const frames = new Map();
  return sources.map((source, index) => {
    const key = orientationKey(source.matrix);
    if (!frames.has(key)) frames.set(key, { matrix: source.matrix, inverse: matrixTranspose(source.matrix) });
    const frame = frames.get(key);
    const basis = matrixMultiply(frame.inverse, source.matrix);
    const first = matrixVector(basis, source.from),
      second = matrixVector(basis, source.to);
    const min = first.map((value, axis) => snap(Math.min(value, second[axis]) - thickness));
    const max = first.map((value, axis) => snap(Math.max(value, second[axis]) + thickness));
    const faces = basis.map((row, axis) => {
      const sourceAxis = row.findIndex((value) => Math.abs(value) > 0.5);
      const pair = source.faces[sourceAxis];
      // The face names are tied to the directed endpoints, even on a negative axis.
      const length = second[axis] - first[axis];
      return length > epsilon || (Math.abs(length) <= epsilon && row[sourceAxis] > 0) ? pair : [pair[1], pair[0]];
    });
    const bounds = frame.matrix.map((row) => [
      row.reduce((sum, value, axis) => sum + value * (value >= 0 ? min[axis] : max[axis]), 0),
      row.reduce((sum, value, axis) => sum + value * (value >= 0 ? max[axis] : min[axis]), 0)
    ]);
    const flat = first.some((value, axis) => Math.abs(value - second[axis]) <= epsilon);
    return { index, frame, min, max, faces, bounds, flat, nearby: [] };
  });
}

function findNeighbors(boxes) {
  const active = new Set();
  for (const box of [...boxes].sort((left, right) => left.bounds[0][0] - right.bounds[0][0])) {
    for (const other of active) {
      if (other.bounds[0][1] < box.bounds[0][0] - epsilon) active.delete(other);
      else if (
        box.bounds.every(
          ([min, max], axis) => other.bounds[axis][0] <= max + epsilon && other.bounds[axis][1] >= min - epsilon
        )
      ) {
        box.nearby.push(other);
        other.nearby.push(box);
      }
    }
    active.add(box);
  }
}

function uncoveredRectangles(bounds, masks) {
  const clipped = masks
    .map((mask) =>
      mask.map((value, index) => (index < 2 ? Math.max(value, bounds[index]) : Math.min(value, bounds[index])))
    )
    .filter(([x, y, right, bottom]) => right - x > epsilon && bottom - y > epsilon);
  if (!clipped.length) return [bounds];
  if (clipped.some((mask) => mask.every((value, index) => Math.abs(value - bounds[index]) <= epsilon))) return [];

  const boundaries = [0, 1].map((axis) => new Set(clipped.flatMap((mask) => [mask[axis], mask[axis + 2]])));
  const axis = boundaries[1].size < boundaries[0].size ? 1 : 0;
  const across = 1 - axis;
  const changes = new Map([
    [bounds[axis], []],
    [bounds[axis + 2], []]
  ]);
  for (const mask of clipped) {
    for (const index of [axis, axis + 2]) {
      if (!changes.has(mask[index])) changes.set(mask[index], []);
      changes.get(mask[index]).push([mask, index === axis]);
    }
  }
  const coordinates = [...changes.keys()].sort((a, b) => a - b);
  const active = new Set(),
    rectangles = [];
  for (let i = 0; i < coordinates.length - 1; i++) {
    const start = coordinates[i],
      end = coordinates[i + 1];
    for (const [mask, entering] of changes.get(start)) {
      if (entering) active.add(mask);
      else active.delete(mask);
    }
    if (end - start <= epsilon) continue;
    let cursor = bounds[across];
    const append = (max) => {
      if (max - cursor <= epsilon) return;
      rectangles.push(axis === 0 ? [start, cursor, end, max] : [cursor, start, max, end]);
    };
    for (const mask of [...active].sort((first, second) => first[across] - second[across])) {
      append(mask[across]);
      cursor = Math.max(cursor, mask[across + 2]);
    }
    append(bounds[across + 2]);
  }
  return mergeAlong(rectangles, axis);
}

function coversAlignedFace(other, box, axis, side, plane) {
  const near = side ? other.min[axis] : other.max[axis];
  const far = side ? other.max[axis] : other.min[axis];
  const sign = side ? 1 : -1;
  return (
    sign * (plane - near) >= -epsilon &&
    (sign * (far - plane) > epsilon ||
      (Math.abs(far - plane) <= epsilon && other.index < box.index && other.faces[axis][side]))
  );
}

function planeMask(box, other, axis, side, plane, u, v) {
  const basis = matrixMultiply(other.frame.inverse, box.frame.matrix);
  const direction = side ? 1 : -1;
  let offset = direction * 4 * epsilon;
  if (other.index < box.index) {
    const parallel = basis.findIndex((row) => Math.abs(row[u]) <= epsilon && Math.abs(row[v]) <= epsilon);
    if (parallel >= 0) {
      const sign = basis[parallel][axis];
      const otherSide = sign * direction > 0 ? 1 : 0;
      const boundary = (otherSide ? other.max : other.min)[parallel];
      if (other.faces[parallel][otherSide] && Math.abs(sign * plane - boundary) <= epsilon) offset = -offset;
    }
  }
  const outside = plane + offset;
  return basis.flatMap((row, component) => [
    [row[u], row[v], other.max[component] - row[axis] * outside],
    [-row[u], -row[v], row[axis] * outside - other.min[component]]
  ]);
}

function intersectMask([left, top, right, bottom], mask) {
  let polygon = [
    [left, top],
    [right, top],
    [right, bottom],
    [left, bottom]
  ];
  for (const [a, b, limit] of mask) {
    const clipped = [];
    let previous = polygon.at(-1);
    let before = a * previous[0] + b * previous[1] - limit;
    for (const point of polygon) {
      const after = a * point[0] + b * point[1] - limit;
      if (before <= 0 !== after <= 0) {
        const t = before / (before - after);
        clipped.push(previous.map((value, axis) => value + t * (point[axis] - value)));
      }
      if (after <= 0) clipped.push(point);
      previous = point;
      before = after;
    }
    if (clipped.length < 3) return [];
    polygon = clipped;
  }
  return polygon;
}

function polygonSpan(polygon, axis, coordinate) {
  const across = 1 - axis;
  const values = [];
  let previous = polygon.at(-1);
  for (const point of polygon) {
    const length = point[axis] - previous[axis];
    if (Math.abs(point[axis] - coordinate) <= epsilon) values.push(point[across]);
    if (Math.abs(length) > epsilon) {
      const t = (coordinate - previous[axis]) / length;
      if (t > 0 && t < 1) values.push(previous[across] + t * (point[across] - previous[across]));
    }
    previous = point;
  }
  return [Math.min(...values), Math.max(...values)];
}

function maskBands(polygon, axis, tolerance) {
  const coordinates = [...new Set(polygon.map((point) => snap(point[axis])))].sort((a, b) => a - b);
  const spans = coordinates.map((coordinate) => polygonSpan(polygon, axis, coordinate));
  const bands = [];
  for (let i = 1; i < coordinates.length; i++) {
    const start = spans[i - 1],
      end = spans[i];
    const variation = Math.max(Math.abs(end[0] - start[0]), Math.abs(end[1] - start[1]));
    const slices = Math.max(1, Math.min(24, Math.ceil(variation / tolerance)));
    bands.push({ start, end, low: coordinates[i - 1], high: coordinates[i], slices });
  }
  return bands;
}

// A Cube cannot express a diagonal cut. Cover each convex intersection with
// short axis-aligned strips, using the cheaper direction and splitting only
// where its sloped edges move far enough to matter.
function obliqueRectangles(rect, mask, tolerance) {
  const polygon = intersectMask(rect, mask);
  if (!polygon.length) return [];
  const bands = [maskBands(polygon, 0, tolerance), maskBands(polygon, 1, tolerance)];
  const cost = (entries) => entries.reduce((sum, entry) => sum + entry.slices, 0);
  const axis = cost(bands[1]) < cost(bands[0]) ? 1 : 0;
  return bands[axis].flatMap(({ start, end, low, high, slices }) =>
    Array.from({ length: slices }, (_, index) => {
      const t0 = index / slices,
        t1 = (index + 1) / slices;
      const from = snap(low + (high - low) * t0),
        to = snap(low + (high - low) * t1);
      const a = snap(start[0] + (end[0] - start[0]) * (end[0] < start[0] ? t1 : t0));
      const b = snap(start[1] + (end[1] - start[1]) * (end[1] > start[1] ? t1 : t0));
      return axis === 0 ? [from, a, to, b] : [a, from, b, to];
    })
  );
}

function collectFaces(boxes, thickness) {
  const planes = new Map();
  for (const box of boxes) {
    if (!planes.has(box.frame)) planes.set(box.frame, new Map());
    const framePlanes = planes.get(box.frame);
    for (const axis of axes) {
      const [u, v] = otherAxes(axis);
      for (const side of [0, 1]) {
        if (!box.faces[axis][side]) continue;
        const plane = (side ? box.max : box.min)[axis];
        const bounds = [box.min[u], box.min[v], box.max[u], box.max[v]];
        // Flat procedural pieces already approximate a larger polygon, so
        // avoid baking dozens of tiny strips along each tessellation edge.
        const tolerance = box.flat
          ? Math.max(thickness / 3, Math.max(bounds[2] - bounds[0], bounds[3] - bounds[1]) / 24)
          : thickness / 3;
        const masks = [];
        for (const other of box.nearby) {
          if (other.frame !== box.frame) {
            const mask = planeMask(box, other, axis, side, plane, u, v);
            masks.push(...obliqueRectangles(bounds, mask, tolerance));
          } else if (coversAlignedFace(other, box, axis, side, plane)) {
            masks.push([other.min[u], other.min[v], other.max[u], other.max[v]]);
          }
        }
        const rectangles = uncoveredRectangles(bounds, masks);
        if (!rectangles.length) continue;
        const key = `${axis}:${side}:${plane}`;
        if (!framePlanes.has(key)) framePlanes.set(key, { axis, side, plane, rectangles: [] });
        const accumulated = framePlanes.get(key).rectangles;
        for (const rectangle of rectangles) accumulated.push(rectangle);
      }
    }
  }
  return planes;
}

function mergeAlong(rectangles, axis) {
  const parallel = 1 - axis;
  const strips = new Map();
  for (const rectangle of rectangles) {
    const key = `${rectangle[parallel]}:${rectangle[parallel + 2]}`;
    if (!strips.has(key)) strips.set(key, []);
    strips.get(key).push(rectangle);
  }
  return [...strips.values()].flatMap((strip) => {
    strip.sort((left, right) => left[axis] - right[axis]);
    const merged = [strip[0]];
    for (const rectangle of strip.slice(1)) {
      const previous = merged.at(-1);
      if (rectangle[axis] <= previous[axis + 2] + epsilon)
        previous[axis + 2] = Math.max(previous[axis + 2], rectangle[axis + 2]);
      else merged.push(rectangle);
    }
    return merged;
  });
}

function mergedFaces(planes) {
  return [...planes.values()].flatMap(({ axis, side, plane, rectangles }) => {
    let count;
    do {
      count = rectangles.length;
      rectangles = mergeAlong(mergeAlong(rectangles, 0), 1);
    } while (rectangles.length < count);
    const [u, v] = otherAxes(axis);
    return rectangles.map((rect) => {
      const min = [],
        max = [];
      min[axis] = max[axis] = plane;
      [min[u], min[v], max[u], max[v]] = rect;
      return { axis, side, min, max };
    });
  });
}

const rectKey = (axis, side, min, max) => `${axis}:${side}:${min}:${max}`;
const edgeKey = (varying, min, max) => `${varying}:${min}:${max}`;

function faceEdges(face) {
  const [u, v] = otherAxes(face.axis);
  return [
    [u, v],
    [v, u]
  ].flatMap(([varying, fixed]) =>
    [face.min[fixed], face.max[fixed]].map((value) => {
      const min = [...face.min],
        max = [...face.max];
      min[fixed] = max[fixed] = value;
      return edgeKey(varying, min, max);
    })
  );
}

function packFaces(faces, matrix, thickness) {
  const remaining = new Map(faces.map((face) => [rectKey(face.axis, face.side, face.min, face.max), face]));
  const edges = new Map(),
    parallel = new Map();
  const add = (map, key, face) => {
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(face);
  };
  const parallelKey = (face, side) => {
    const [u, v] = otherAxes(face.axis);
    return `${face.axis}:${side}:${face.min[u]}:${face.min[v]}:${face.max[u]}:${face.max[v]}`;
  };
  for (const face of faces) {
    for (const key of faceEdges(face)) add(edges, key, face);
    add(parallel, parallelKey(face, face.side), face);
  }
  const matches = (min, max) =>
    axes
      .flatMap((axis) =>
        [0, 1].map((side) => {
          const faceMin = [...min],
            faceMax = [...max];
          faceMin[axis] = faceMax[axis] = (side ? max : min)[axis];
          return remaining.get(rectKey(axis, side, faceMin, faceMax));
        })
      )
      .filter(Boolean);
  const cubes = [];
  for (const face of faces) {
    if (!remaining.has(rectKey(face.axis, face.side, face.min, face.max))) continue;
    let best = null;
    const partners = new Set(faceEdges(face).flatMap((key) => edges.get(key) || []));
    const opposite = (parallel.get(parallelKey(face, 1 - face.side)) || [])
      .filter((other) => (other.min[face.axis] - face.min[face.axis]) * (face.side ? -1 : 1) > epsilon)
      .sort(
        (a, b) => Math.abs(a.min[face.axis] - face.min[face.axis]) - Math.abs(b.min[face.axis] - face.min[face.axis])
      );
    for (const partner of [...partners, ...opposite]) {
      if (partner === face || !remaining.has(rectKey(partner.axis, partner.side, partner.min, partner.max))) continue;
      const min = face.min.map((value, axis) => Math.min(value, partner.min[axis]));
      const max = face.max.map((value, axis) => Math.max(value, partner.max[axis]));
      if (min.some((value, axis) => max[axis] - value <= epsilon)) continue;
      const matched = matches(min, max);
      if (!matched.includes(face) || !matched.includes(partner)) continue;
      if (!best || matched.length > best.faces.length) best = { min, max, faces: matched };
      if (matched.length === 6) break;
    }
    if (!best) {
      const min = [...face.min],
        max = [...face.max];
      if (face.side) min[face.axis] -= thickness;
      else max[face.axis] += thickness;
      best = { min, max, faces: [face] };
    }
    const visible = Object.fromEntries(directions.flat().map((direction) => [direction, null]));
    for (const part of best.faces) {
      remaining.delete(rectKey(part.axis, part.side, part.min, part.max));
      // All dimensions run from max to min, reversing the winding and the physical face names.
      visible[directions[part.axis][1 - part.side]] = {};
    }
    cubes.push({ matrix, from: best.max, to: best.min, faces: visible });
  }
  return cubes;
}

export function buildOutlineShell(sources, thickness) {
  if (!(thickness > epsilon)) return [];
  const boxes = prepareBoxes(sources, thickness);
  findNeighbors(boxes);
  return [...collectFaces(boxes, thickness)].flatMap(([frame, planes]) =>
    packFaces(mergedFaces(planes), frame.matrix, thickness)
  );
}
