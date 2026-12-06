import { writeTransitionChannel, valueAtAnimationKey } from './transition-export.js';
import { negateMolangSource } from '../../common/molang/source.js';
import { exactDrawingExpression } from '../curves/drawing-native-source.js';
import { combinedValue, replaceLerpTime } from '../curves/curve-program.js';
import { blockbenchMolangSource, portableMolangSource } from './molang-source.js';

// CB and BB 5 use editor-space axes. The project's nested outliner uses BB
// 4.10 serialization, whose animation X / rotation Y signs are reversed.
export function blockbenchVector(values, channel, legacy) {
  if (!legacy || channel === 'scale') return values;
  return values.map((value, axis) =>
    axis === 0 || (channel === 'rotation' && axis === 1)
      ? typeof value === 'number'
        ? value === 0
          ? 0
          : -value
        : portableMolangSource(negateMolangSource(value))
      : value
  );
}

export function blockbenchChannel(track, channel, fps, options) {
  if (!track[channel]?.length) return [];
  const expand = (values, factors = [1, 1, 1]) =>
    factors.map((factor, axis) =>
      axis === 0 || factor === 1
        ? values[0]
        : typeof values[0] === 'number'
          ? values[0] * factor
          : combinedValue([values[0]], (own) => `${own}*(${factor})`)
    );
  const prepared = {
    ...track,
    [channel]: track[channel].map((key) => ({
      ...key,
      ...(key.uniform ? { value: expand(key.value, key.uniformFactors), uniform: false } : {}),
      ...(key.pre && key.uniformPre ? { pre: expand(key.pre, key.uniformPreFactors), uniformPre: false } : {})
    }))
  };
  // Blockbench does not execute CB connector metadata or Gecko easing fields.
  // Use standard pre/post values and cancel its linear interpolation. Replace
  // key_frame_lerp_time with explicit animation time, which BB also supports.
  const values = writeTransitionChannel(
    prepared,
    channel,
    fps,
    (value) => blockbenchVector(value, channel, true),
    false,
    {
      explicitTime: true,
      linearOnly: true,
      curveOptions: options?.nativeCurves ? { drawingExpression: exactDrawingExpression } : undefined
    }
  );
  const rawKeys = new Map(
    prepared[channel].map((key) => [
      String(key.frame / fps),
      blockbenchVector(
        key.value.map((value) => replaceLerpTime(value, '0')),
        channel,
        true
      )
    ])
  );
  return Object.entries(values).map(([time, entry]) => {
    const raw = rawKeys.get(time);
    // BB displays the incoming data point at an exact key, unlike CB's outgoing
    // value. Guard only the exact timestamp; the one-sided limits stay intact.
    const point = (value) =>
      Object.fromEntries(
        ['x', 'y', 'z'].map((axis, i) => [axis, blockbenchMolangSource(valueAtAnimationKey(value[i], raw[i], time))])
      );
    return {
      channel,
      time: Number(time),
      interpolation: 'linear',
      data_points: Array.isArray(entry) ? [point(entry)] : [point(entry.pre), point(entry.post)]
    };
  });
}

// Ignore CB metadata when another editor changes the standard keyframes. This
// fingerprint is an edit detector, not a security/integrity boundary.
export function blockbenchKeysHash(keys) {
  const canonical = (value) =>
    Array.isArray(value)
      ? value.map(canonical)
      : value && typeof value === 'object'
        ? Object.fromEntries(
            Object.keys(value)
              .sort()
              .map((key) => [key, canonical(value[key])])
          )
        : value;
  const text = JSON.stringify(
    canonical(
      keys.map(
        ({
          channel,
          time,
          interpolation,
          data_points,
          easing,
          easingArgs,
          uniform,
          bezier_left_time,
          bezier_right_time,
          bezier_left_value,
          bezier_right_value
        }) => ({
          channel,
          time,
          interpolation,
          data_points,
          easing,
          easingArgs,
          uniform,
          bezier_left_time,
          bezier_right_time,
          bezier_left_value,
          bezier_right_value
        })
      )
    )
  );
  let a = 2166136261,
    b = 5381;
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 16777619);
    b = Math.imul(b, 33) ^ text.charCodeAt(i);
  }
  return `${a >>> 0}:${b >>> 0}`;
}
