import { easingFormula } from './easing.js';
import { valueProgram, replaceLerpTime } from './curve-program.js';
import { sampleCurveSource, curveExpressions, constantCurveSourceAxis } from './custom-curve.js';
import { isFunctionCurve, functionCurveSource, replaceCurveX, functionPeakOffset } from './function-curve.js';
import {
  constantCurveProfile,
  CURVE_PEAK_STEPS,
  CURVE_PEAK_REFINEMENTS,
  CURVE_ENDPOINT_TOLERANCE,
  CURVE_ENDPOINT_PROBE
} from './function-curve-peak.js';
import { stabilizeMolangTrig } from '../../common/molang/stable-trig.js';
import { isDrawingCurve, drawingExpression, drawingShared } from './drawing-curve.js';

// Molang's parser does not accept scientific notation. Keep small coefficients
// stable even when a later coordinate conversion serializes the parsed AST.
const number = (value) => {
  const [mantissa, exponent] = Number(value.toPrecision(14)).toString().split('e');
  return exponent === undefined ? mantissa : `(${mantissa}*math.pow(10,${Number(exponent)}))`;
};

// Compile a curve as a small program, not recursively substituted text. Shared
// source/domain evaluations are memoized: repeated Molang splits grow with the
// curve's dependencies rather than multiplying the formula at every level.
function curveProgram(curve, u, a, b, axis, options = {}) {
  const nativeOptions = options.drawingExpression ? { nativeCurves: true } : undefined;
  const sources = [...curveExpressions(curve, nativeOptions), a, b, u]
    .join(' ')
    .toLowerCase()
    .replace(/\bt\./g, 'temp.');
  let prefix = 'temp.cbc_';
  while (sources.includes(prefix)) prefix += 'x';
  const code = [],
    memo = new WeakMap();
  let serial = 0;
  const variable = () => `${prefix}${serial++}`;
  const emit = (expression) => {
    const name = variable();
    code.push(`${name}=(${expression});`);
    return name;
  };
  const input = (value) => {
    if (typeof value === 'number') return number(value);
    const name = variable();
    code.push(valueProgram(value, name, `${name}_done`));
    return name;
  };
  const at = (position) =>
    position.scale === 0 ? number(position.offset) : `(${number(position.offset)}+${number(position.scale)}*(${u}))`;
  const point = (point, position) => {
    const value = input(replaceLerpTime(point.value[point.uniform ? 0 : axis], at(position)));
    return point.uniform && point.factors[axis] !== 1 ? emit(`${value}*${number(point.factors[axis])}`) : value;
  };

  function slice(curve, position, a, b) {
    if (isDrawingCurve(curve)) {
      const progress = at(position),
        offset = input((options.drawingExpression || drawingExpression)(curve, axis, progress));
      return emit(
        drawingShared(curve) ? `${a}+(${b}-${a})*(${progress}+${offset})` : `${a}+(${b}-${a})*${progress}+${offset}`
      );
    }
    if (isFunctionCurve(curve)) {
      const expression = replaceCurveX(functionCurveSource(curve, axis));
      const profile = constantCurveProfile(expression);
      const first = profile ? number(profile.first) : input(stabilizeMolangTrig(replaceLerpTime(expression, '0')));
      const last = profile ? number(profile.last) : input(stabilizeMolangTrig(replaceLerpTime(expression, '1')));
      const current = input(stabilizeMolangTrig(replaceLerpTime(expression, at(position)))),
        span = emit(`${last}-${first}`);
      let normalized, closed;
      if (profile) {
        closed = profile.closed ? '1' : '0';
        normalized = profile.closed
          ? profile.peak > 0
            ? `(${current}-${first})/${number(profile.peak)}`
            : '0'
          : `(${current}-${first})/${span}`;
      } else {
        const middle = input(replaceLerpTime(expression, '.5'));
        const probe = input(replaceLerpTime(expression, number(CURVE_ENDPOINT_PROBE)));
        closed = emit(
          `math.abs(${span})<=${number(CURVE_ENDPOINT_TOLERANCE)}*math.max(math.abs(${span}),math.max(math.abs(${probe}-${first}),math.abs(${middle}-${first})))`
        );
        const start = code.length;
        const samples = Array.from({ length: CURVE_PEAK_STEPS - 1 }, (_, i) =>
          input(replaceLerpTime(expression, number((i + 1) / CURVE_PEAK_STEPS)))
        );
        const aggregate = (values, operation = 'max') =>
          values.length === 1
            ? values[0]
            : `math.${operation}(${aggregate(values.slice(0, values.length >> 1), operation)},${aggregate(values.slice(values.length >> 1), operation)})`;
        const maximumName = emit(aggregate([first, ...samples])),
          minimumName = emit(aggregate([first, ...samples], 'min'));
        const direction = emit(`${maximumName}>${first}||${minimumName}==${first}?1:-1`);
        const extreme = emit(`${direction}>0?${maximumName}:${minimumName}`);
        const best = emit(
          aggregate(samples.map((sample, i) => `${sample}==${extreme}?${number((i + 1) / CURVE_PEAK_STEPS)}:0`))
        );
        const coarseBody = code.splice(start).join('');
        const refinementStart = code.length;
        for (let i = 0; i < CURVE_PEAK_REFINEMENTS; i++) {
          const step = 1 / (CURVE_PEAK_STEPS * 4 ** i);
          const left = input(replaceLerpTime(expression, `math.max(0,${best}-${number(step)})`));
          const right = input(replaceLerpTime(expression, `math.min(1,${best}+${number(step)})`));
          const denominator = emit(`${direction}*(${left}-2*${extreme}+${right})`);
          const position = emit(
            `${denominator}<0?math.clamp(${best}+math.clamp(${number(0.5 * step)}*${direction}*(${left}-${right})/${denominator},${number(-step)},${number(step)}),0,1):${best}`
          );
          const candidate = input(replaceLerpTime(expression, position));
          code.push(
            `${best}=(${direction}>0?${candidate}>${extreme}:${candidate}<${extreme})?${position}:${best};${extreme}=${direction}>0?math.max(${extreme},${candidate}):math.min(${extreme},${candidate});`
          );
        }
        const refinementBody = code.splice(refinementStart).join(''),
          peakName = variable();
        code.push(
          `${peakName}=0;${closed}?{${coarseBody}math.abs(${extreme}-${first})>0?{${refinementBody}};${peakName}=math.abs(${extreme}-${first});};`
        );
        normalized = `${closed}?(${peakName}>0?(${current}-${first})/${peakName}:0):(${current}-${first})/${span}`;
      }
      const end = closed === '0' ? '1' : closed === '1' ? `${a}==${b}?0:1` : `(${closed})&&${a}==${b}?0:1`;
      const progress = emit(`${at(position)}<=0?0:(${at(position)}>=1?(${end}):(${normalized}))`);
      const offset = functionPeakOffset(curve, axis);
      const value = emit(
        `${at(position)}>=1?${b}:${a}+(${offset !== 0 ? `${a}==${b}?${number(offset)}:` : ''}${b}-${a})*${progress}`
      );
      if (!curve.source || !curve.domain || Number.isFinite(constantCurveSourceAxis(curve.source, axis))) return value;
      const before = source(curve.source, { offset: curve.domain[0], scale: 0 });
      const after = source(curve.source, { offset: curve.domain[1], scale: 0 });
      return emit(
        `${offset !== 0 ? `(${a}==${b})||` : ''}math.abs(${after}-${before})>math.pow(10,-10)?${value}:${a}+(${b}-${a})*${at(position)}+${progress}-${at(position)}`
      );
    }
    if (!curve?.source || !curve.domain) return emit(`${a}+(${b}-${a})*${at(position)}`);
    const [start, end] = curve.domain;
    const first = source(curve.source, { offset: start, scale: 0 });
    const last = source(curve.source, { offset: end, scale: 0 });
    const current = source(curve.source, {
      offset: start + (end - start) * position.offset,
      scale: (end - start) * position.scale
    });
    const span = emit(`${last}-${first}`),
      progress = at(position);
    return emit(
      `math.abs(${span})>math.pow(10,-10)?${a}+(${b}-${a})*(${current}-${first})/${span}` +
        `:${a}+(${b}-${a})*${progress}+${current}-${first}-${span}*${progress}`
    );
  }

  function source(value, position) {
    let samples = memo.get(value);
    if (!samples) memo.set(value, (samples = new Map()));
    const id = `${position.offset.toPrecision(14)}:${position.scale.toPrecision(14)}`;
    if (samples.has(id)) return samples.get(id);
    const progress = at(position);
    let result;
    const constant = constantCurveSourceAxis(value, axis);
    if (Number.isFinite(constant)) result = number(constant);
    else if (position.scale === 0 && ![...curveExpressions({ source: value }, nativeOptions)].length)
      result = number(sampleCurveSource(value, position.offset, undefined, undefined, nativeOptions)[axis]);
    else if (value.type === 'transformed')
      result = emit(
        `${source(value.source, position)}*${number(value.scale[axis])}` +
          `+${progress}*${number(value.linear[axis])}+${number(value.offset[axis])}`
      );
    else {
      const points = value.points.map((value) => point(value, position));
      if (value.type === 'custom') result = slice(value.curve, position, points[0], points[1]);
      else if (value.type === 'catmullrom') {
        const [p0, a, b, p3] = points;
        result = emit(
          `.5*(2*${a}+(-${p0}+${b})*${progress}+(2*${p0}-5*${a}+4*${b}-${p3})*math.pow(${progress},2)` +
            `+(-${p0}+3*${a}-3*${b}+${p3})*math.pow(${progress},3))`
        );
      } else {
        const argument = value.args?.[0] === undefined ? undefined : input(replaceLerpTime(value.args[0], progress));
        const eased = `((${progress})<=0?0:((${progress})>=1?1:(${easingFormula(value.type, progress, argument)})))`;
        result = emit(`${points[0]}+(${points[1]}-${points[0]})*${eased}`);
      }
    }
    samples.set(id, result);
    return result;
  }

  const result = slice(curve, { offset: 0, scale: 1 }, input(a), input(b));
  return `${code.join('')}return ${result};`;
}

// Both native pre/post sides receive the complete function. Native linear
// interpolation multiplies it by (1-u)+u, with no endpoint division.
export function customCurveFormula(curve, u, a, b, options) {
  return a.map((value, axis) => curveProgram(curve, u, value, b[axis], axis, options));
}
