import { channelTransitions, syncTrackTransitions } from '../keys/transitions.js';
import {
  drawingDefinition,
  drawingProfile,
  drawingShared,
  setDrawingDefinition,
  actualDrawingDefinition
} from './drawing-curve.js';

const UNIT_ENDPOINTS = [
  [0, 0, 0],
  [1, 1, 1]
];

export function adjacentBezier(track, channel, from, to, side, curve = null) {
  const segments = channelTransitions(track, channel);
  let low = 0,
    high = segments.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (segments[middle].from < from) low = middle + 1;
    else high = middle;
  }
  const index = segments[low]?.from === from && segments[low]?.to === to ? low : -1;
  const segment = segments[index + (side === 0 ? -1 : 1)];
  return index >= 0 &&
    (curve || segments[index].curve)?.editorMode === 'bezier' &&
    segment?.type === 'custom' &&
    segment.curve?.editorMode === 'bezier' &&
    drawingShared(curve || segments[index].curve) === drawingShared(segment.curve)
    ? segment
    : null;
}
export function numericBezierEndpoints(track, channel, segment) {
  const keys = track[channel] || [],
    left = keys.find((key) => key.frame === segment.from),
    right = keys.find((key) => key.frame === segment.to);
  const vector = (key, pre = false) => {
    if (!key) return [];
    const incoming = pre && key.pre !== undefined,
      values = incoming ? key.pre : key.value;
    const uniform = incoming ? key.uniformPre : key.uniform,
      factors = (incoming ? key.uniformPreFactors : key.uniformFactors) || [1, 1, 1];
    return [0, 1, 2].map((axis) =>
      uniform ? (typeof values[0] === 'number' ? values[0] * factors[axis] : NaN) : values[axis]
    );
  };
  const result = [vector(left), vector(right, true)];
  return result.flat().every(Number.isFinite) && result.every((value) => value.length === 3) ? result : null;
}
export function bezierHandleVector(definition, side, endpoints, axis, segment) {
  const [x, offset] = definition.handles[side],
    a = endpoints[0][axis],
    b = endpoints[1][axis];
  return [(x - side) * (segment.to - segment.from), a + (b - a) * x + offset - (side ? b : a)];
}
export function drawingBezierVector(curve, side, endpoints, axis, segment, normalized = false) {
  return bezierHandleVector(
    normalized ? drawingDefinition(curve, axis) : actualDrawingDefinition(curve, axis, endpoints),
    side,
    normalized ? UNIT_ENDPOINTS : endpoints,
    axis,
    segment
  );
}
const linkedDefinition = (definition, side, value) => {
  const links = [...(definition.links || [false, false])];
  links[side] = value;
  return { ...definition, links };
};
function replaceDefinitions(curve, definitions) {
  if (drawingShared(curve) && definitions.every((value) => JSON.stringify(value) === JSON.stringify(definitions[0])))
    return setDrawingDefinition(curve, 0, definitions[0]);
  const profile = { ...drawingProfile(curve), shared: false, axes: definitions, separateInitialized: true };
  return { ...curve, drawings: { ...curve.drawings, bezier: profile } };
}
function orientHandle(definition, side, vector, endpoints, axis, segment) {
  const old = bezierHandleVector(definition, side, endpoints, axis, segment);
  const sourceLength = Math.hypot(...vector),
    length = Math.hypot(...old);
  if (!sourceLength || !length) return definition;
  const desired = vector.map((value) => (-value * length) / sourceLength),
    duration = segment.to - segment.from;
  const low = side === 0 ? 0 : definition.handles[0][0],
    high = side === 0 ? definition.handles[1][0] : 1;
  const x = Math.max(low, Math.min(high, side + desired[0] / duration));
  const factor = desired[0] === 0 ? 1 : ((x - side) * duration) / desired[0];
  const a = endpoints[0][axis],
    b = endpoints[1][axis],
    value = (side ? b : a) + desired[1] * factor;
  const handles = definition.handles.map((point) => [...point]);
  handles[side] = [x, value - a - (b - a) * x];
  return { ...definition, handles };
}

// Shared joins use normalized easing coordinates. Independent joins use actual
// values. Mixed sharing states cannot be linked or silently change each other.
export function editBezierJoint(
  context,
  curve,
  axis,
  side,
  { toggle = false, synchronize = false, endpoints = () => null } = {}
) {
  const { selection, clip } = context,
    track = clip.tracks[selection.uid];
  const neighbor = adjacentBezier(track, selection.channel, selection.from, selection.to, side, curve);
  if (!neighbor) return { curve, neighbors: [] };
  const definitions = [0, 1, 2].map((index) => drawingDefinition(curve, index));
  const enabled = toggle ? !definitions[axis].links?.[side] : Boolean(definitions[axis].links?.[side]);
  if (!toggle && !synchronize && !enabled) return { curve, neighbors: [] };
  const normalized = drawingShared(curve) && drawingShared(neighbor.curve);
  const ownValues = normalized ? UNIT_ENDPOINTS : endpoints(selection),
    otherValues = normalized ? UNIT_ENDPOINTS : endpoints(neighbor),
    otherSide = 1 - side;
  if (enabled && (!ownValues || !otherValues)) return { curve, neighbors: [] };
  const others = [0, 1, 2].map((index) => drawingDefinition(neighbor.curve, index));
  for (const index of drawingShared(curve) ? [0, 1, 2] : [axis]) {
    definitions[index] = linkedDefinition(definitions[index], side, enabled);
    others[index] = linkedDefinition(others[index], otherSide, enabled);
    if (enabled)
      others[index] = orientHandle(
        others[index],
        otherSide,
        bezierHandleVector(definitions[index], side, ownValues, index, selection),
        otherValues,
        index,
        neighbor
      );
  }
  const next = replaceDefinitions(curve, definitions),
    other = replaceDefinitions(neighbor.curve, others);
  return { curve: next, neighbors: [{ from: neighbor.from, to: neighbor.to, curve: other }] };
}

// Key-value edits change the endpoint baselines as well as the join itself.
// Reconcile only nearby joins; retiming a whole selection already scans its
// affected tracks and can request the complete channel once.
export function reconcileBezierJoints(clip, uid, channel, frames = null) {
  const track = clip.tracks[uid],
    keys = track?.[channel] || [],
    segments = channelTransitions(track, channel),
    indexes = new Set();
  let reconciled = false;
  if (!frames) for (let i = 0; i < segments.length - 1; i++) indexes.add(i);
  else
    for (const frame of frames) {
      let low = 0,
        high = keys.length;
      while (low < high) {
        const middle = (low + high) >>> 1;
        if (keys[middle].frame < frame) low = middle + 1;
        else high = middle;
      }
      for (let i = Math.max(0, low - 2); i <= Math.min(segments.length - 2, low + 1); i++) indexes.add(i);
    }
  for (const index of [...indexes].sort((a, b) => a - b)) {
    const left = segments[index],
      right = segments[index + 1];
    if (left?.curve?.editorMode !== 'bezier' || right?.curve?.editorMode !== 'bezier') continue;
    const context = { clip, selection: { uid, channel, from: left.from, to: left.to } };
    for (const axis of drawingShared(left.curve) ? [0] : [0, 1, 2]) {
      if (!drawingDefinition(left.curve, axis).links?.[1]) continue;
      track.transitions ||= {};
      track.transitions[channel] = segments;
      const result = editBezierJoint(context, left.curve, axis, 1, {
        endpoints: (segment) => numericBezierEndpoints(track, channel, segment)
      });
      left.curve = result.curve;
      for (const item of result.neighbors)
        if (item.from === right.from && item.to === right.to) right.curve = item.curve;
      reconciled = true;
    }
  }
  if (reconciled) syncTrackTransitions(track);
}
