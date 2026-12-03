import { restChannel } from '../channels.js';
import { easingProgress } from '../curves/easing.js';
import { legacyTransition } from './transitions.js';
import { sampleCustomCurve } from '../curves/custom-curve.js';

export function findAnimationKey(keys, frame) {
  if (!keys?.length) return null;
  let low = 0,
    high = keys.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (keys[middle].frame < frame - 1e-8) low = middle + 1;
    else high = middle;
  }
  while (low < keys.length && keys[low].frame <= frame + 1e-8) {
    if (Math.abs(keys[low].frame - frame) < 1e-8) return keys[low];
    low++;
  }
  return null;
}

export function animationVector(value, fallback) {
  const values = Array.isArray(value)
    ? value.length === 1
      ? [value[0], value[0], value[0]]
      : value
    : typeof value === 'number' || typeof value === 'string'
      ? [value, value, value]
      : [];
  return fallback.map((number, axis) => {
    const entry = values[axis];
    if (typeof entry === 'string') return entry.trim() && Number.isFinite(Number(entry)) ? Number(entry) : entry;
    return Number.isFinite(entry) ? entry : number;
  });
}
function channelVector(value, channel, frame, lerp, evaluate, uniform = false, factors = [1, 1, 1]) {
  let first;
  return restChannel(channel).map((fallback, axis) => {
    if (uniform && axis) return first * factors[axis];
    const entry = value?.[axis];
    const number =
      typeof entry === 'string' && evaluate ? evaluate(entry, fallback, { channel, axis, frame, lerp }) : Number(entry);
    const result = Number.isFinite(number) ? number : fallback;
    if (!axis) first = result;
    return result;
  });
}

// Sampling stays independent of the expression engine. The animation preview
// supplies an evaluator; data-only consumers can still sample numeric tracks.
export function sampleChannel(
  keys,
  frame,
  channel,
  evaluate = null,
  cursor = null,
  transitions = keys?._transitions,
  options
) {
  if (!keys?.length) return restChannel(channel);
  const vector = (key, lerp, pre = false) =>
    channelVector(
      (pre && key.pre) || key.value,
      channel,
      frame,
      lerp,
      evaluate,
      pre && key.pre ? key.uniformPre : key.uniform,
      pre && key.pre ? key.uniformPreFactors : key.uniformFactors
    );
  if (frame < keys[0].frame) return vector(keys[0], 0, true);
  // Sequential playback usually stays in one segment. Seeking and large jumps
  // use binary search instead of walking from frame zero on every sample.
  let index = cursor?.index ?? -1;
  if (
    index < 0 ||
    index >= keys.length ||
    frame < keys[index].frame ||
    (keys[index + 1] && frame >= keys[index + 1].frame)
  ) {
    if (
      index >= 0 &&
      keys[index + 1] &&
      frame >= keys[index + 1].frame &&
      (!keys[index + 2] || frame < keys[index + 2].frame)
    )
      index++;
    else {
      let low = 0,
        high = keys.length;
      while (low < high) {
        const middle = (low + high) >>> 1;
        if (keys[middle].frame <= frame) low = middle + 1;
        else high = middle;
      }
      index = Math.max(0, low - 1);
    }
  }
  if (cursor) cursor.index = index;
  {
    const left = keys[index],
      right = keys[index + 1];
    if (frame === left.frame || !right)
      return vector(left, index > 0 && frame > left.frame ? 1 : 0, frame === left.frame && options?.keySide === 'pre');
    const mix = (frame - left.frame) / (right.frame - left.frame);
    const a = vector(left, mix);
    const transition = transitions?.[index] || legacyTransition(left, right);
    if (transition.type === 'hold') return a;
    const b = vector(right, mix, true);
    if (transition.type === 'custom')
      return sampleCustomCurve(
        transition.curve,
        mix,
        a,
        b,
        (value, axis, lerp) =>
          evaluate ? evaluate(value, restChannel(channel)[axis], { channel, axis, frame, lerp }) : Number(value) || 0,
        undefined,
        options
      );
    if (transition.type !== 'catmullrom') {
      const raw = transition.args?.[0];
      const argument =
        typeof raw === 'string' && evaluate
          ? evaluate(raw, undefined, { channel, axis: 0, frame, lerp: mix })
          : options?.nativeCurves && typeof raw === 'string'
            ? Number.isFinite(Number(raw))
              ? Number(raw)
              : undefined
            : raw;
      const eased = easingProgress(transition.type, mix, argument);
      return a.map((value, axis) => value + (b[axis] - value) * eased);
    }
    const p0 = index > 0 ? vector(keys[index - 1], mix) : a;
    const p3 = keys[index + 2] ? vector(keys[index + 2], mix, true) : b;
    return a.map(
      (value, axis) =>
        0.5 *
        (2 * value +
          (-p0[axis] + b[axis]) * mix +
          (2 * p0[axis] - 5 * value + 4 * b[axis] - p3[axis]) * mix * mix +
          (-p0[axis] + 3 * value - 3 * b[axis] + p3[axis]) * mix * mix * mix)
    );
  }
  return restChannel(channel);
}
