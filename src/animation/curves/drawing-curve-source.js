import { drawingExpression, drawingShared } from './drawing-curve.js';
import { customCurveFormula } from './custom-curve-export.js';
import { combinedValue } from './curve-program.js';

export function drawingCurveSource(curve, track, selection, axis) {
  const x = 'q.key_frame_lerp_time';
  if (drawingShared(curve)) {
    const offset = drawingExpression(curve, 0, x);
    return offset === '0' ? x : `${x}+${offset}`;
  }
  const keys = track[selection.channel],
    left = keys.find((key) => key.frame === selection.from),
    right = keys.find((key) => key.frame === selection.to);
  const vector = (key, pre = false) => {
    const incoming = pre && key.pre !== undefined,
      values = incoming ? key.pre : key.value;
    const uniform = incoming ? key.uniformPre : key.uniform,
      factors = (incoming ? key.uniformPreFactors : key.uniformFactors) || [1, 1, 1];
    return [0, 1, 2].map((index) => {
      const value = values[uniform ? 0 : index],
        factor = uniform ? factors[index] : 1;
      return factor === 1
        ? value
        : typeof value === 'number'
          ? value * factor
          : combinedValue([value], (source) => `${source}*(${factor})`);
    });
  };
  return customCurveFormula(curve, x, vector(left), vector(right, true))[axis];
}
