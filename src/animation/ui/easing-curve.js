import { easingProgress } from '../curves/easing.js';
import { channelTransitions } from '../keys/transitions.js';
import { createAnimationPoseSampler } from '../preview/pose-sampler.js';
import {
  isDrawingCurve,
  drawingDefinition,
  drawingFit,
  drawingShared,
  sampleDrawing
} from '../curves/drawing-curve.js';
import { sampleFourier } from '../curves/fourier-fit.js';
import { animationCurveOptions } from '../../common/core/animation-format.js';

const WIDTH = 400,
  HEIGHT = 200,
  LEFT = 28,
  RIGHT = 386,
  TOP = 28,
  BOTTOM = 164;
const coordinate = (value) => Number(value.toFixed(3));
const plots = new WeakMap();
export const transitionPlot = (svg) => plots.get(svg);
export function curvePlotPoint(svg, clientX, clientY, data = plots.get(svg)) {
  const matrix = svg?.getScreenCTM();
  if (!data || !matrix) return null;
  const point = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
  return curvePlotValue(data, point.x, point.y);
}
export const curvePlotValue = (data, x, y) => [
  (x - LEFT) / (RIGHT - LEFT),
  data.minimum + ((BOTTOM - y) / (BOTTOM - TOP)) * (data.maximum - data.minimum)
];
export function curvePlotCoordinates(data, x, y) {
  return [LEFT + x * (RIGHT - LEFT), BOTTOM - ((y - data.minimum) / (data.maximum - data.minimum)) * (BOTTOM - TOP)];
}
export function curveBaseline(data, axis, x) {
  const samples = data.baselines?.[axis];
  if (!samples) return data.endpoints[0][axis] + (data.endpoints[1][axis] - data.endpoints[0][axis]) * x;
  const position = Math.max(0, Math.min(1, x)) * (samples.length - 1),
    index = Math.min(samples.length - 2, Math.floor(position));
  return samples[index] + (samples[index + 1] - samples[index]) * (position - index);
}

function drawingCurveData(clip, selection, project, keys, index, segment) {
  const fittedPreview = !animationCurveOptions(project)?.nativeCurves;
  const sampler = createAnimationPoseSampler(),
    right = keys[index + 1],
    incoming = right.pre !== undefined;
  const previewProject = {
    formatId: project.formatId,
    groups: [{ uid: selection.uid }],
    molangVariables: project.molangVariables || []
  };
  const previewClip = {
    uid: clip.uid,
    fps: clip.fps,
    tracks: {
      [selection.uid]: {
        [selection.channel]: [
          keys[index],
          {
            ...right,
            value: incoming ? right.pre : right.value,
            pre: undefined,
            uniform: incoming ? right.uniformPre : right.uniform,
            uniformFactors: incoming ? right.uniformPreFactors : right.uniformFactors
          }
        ]
      }
    }
  };
  const a = [...sampler.sample(previewProject, previewClip, selection.uid, segment.from)[selection.channel]];
  const b = [...sampler.sample(previewProject, previewClip, selection.uid, segment.to)[selection.channel]];
  if (sampler.diagnostics().length) return { unavailable: true };
  if (drawingShared(segment.curve)) {
    const curve = segment.curve,
      definition = drawingDefinition(curve),
      fit = fittedPreview ? drawingFit(curve) : null;
    const points = [],
      approximated = [],
      values = [0, 1];
    for (let i = 0; i <= 512; i++) {
      const x = i / 512;
      points.push([x, x + sampleDrawing(definition, curve.editorMode, x)]);
      if (fit) approximated.push([x, x + sampleFourier(fit.coefficients, x)]);
    }
    for (const [x, offset] of curve.editorMode === 'bezier' ? definition.handles : definition.points)
      values.push(x + offset);
    values.push(...points.map((point) => point[1]), ...approximated.map((point) => point[1]));
    const minimum = Math.min(...values),
      maximum = Math.max(...values),
      padding = Math.max(1, maximum - minimum) * 0.12;
    return {
      series: [{ axis: null, points }],
      fitted: fit ? [{ axis: null, points: approximated }] : [],
      minimum: minimum - padding,
      maximum: maximum + padding,
      spline: false,
      actual: false,
      drawing: true,
      shared: true,
      endpoints: [
        [0, 0, 0],
        [1, 1, 1]
      ],
      actualEndpoints: [a, b],
      baselines: null,
      timeRange: [0, 1],
      fits: fit ? [fit] : []
    };
  }
  const dynamic = previewClip.tracks[selection.uid][selection.channel].some((key) =>
    key.value.some((value) => typeof value === 'string')
  );
  const baselines = dynamic ? [[], [], []] : null;
  if (dynamic)
    for (let i = 0; i <= 512; i++) {
      const values = sampler.sample(
        previewProject,
        previewClip,
        selection.uid,
        segment.from + ((segment.to - segment.from) * i) / 512
      )[selection.channel];
      values.forEach((value, axis) => baselines[axis].push(value));
    }
  if (sampler.diagnostics().length) return { unavailable: true };
  const curve = segment.curve,
    series = [],
    fitted = [],
    values = [],
    fits = fittedPreview ? [0, 1, 2].map((axis) => drawingFit(curve, axis)) : [];
  for (let axis = 0; axis < 3; axis++) {
    const definition = drawingDefinition(curve, axis),
      points = [],
      approximated = [];
    for (let i = 0; i <= 512; i++) {
      const x = i / 512,
        baseline = baselines ? baselines[axis][i] : a[axis] + (b[axis] - a[axis]) * x;
      points.push([x, baseline + sampleDrawing(definition, curve.editorMode, x)]);
      if (fittedPreview) approximated.push([x, baseline + sampleFourier(fits[axis].coefficients, x)]);
    }
    for (const [x, offset] of (curve.editorMode === 'bezier' ? definition?.handles : definition?.points) || [])
      values.push(curveBaseline({ baselines, endpoints: [a, b] }, axis, x) + offset);
    values.push(...points.map((point) => point[1]), ...approximated.map((point) => point[1]));
    series.push({ axis: 'xyz'[axis], points });
    if (fittedPreview) fitted.push({ axis: 'xyz'[axis], points: approximated });
  }
  let minimum = Math.min(...values),
    maximum = Math.max(...values);
  const padding = Math.max(maximum - minimum, Math.abs(minimum) * 0.01, 1) * 0.12;
  minimum -= padding;
  maximum += padding;
  return {
    series,
    fitted,
    minimum,
    maximum,
    spline: true,
    actual: true,
    drawing: true,
    endpoints: [a, b],
    baselines,
    timeRange: [segment.from, segment.to],
    fits
  };
}

export function hitTransitionCurves(svg, clientX, clientY, radius = 6) {
  const data = plots.get(svg),
    matrix = svg?.getScreenCTM();
  if (!data || data.unavailable || !matrix) return [];
  const point = ([x, y]) =>
    new DOMPoint(
      LEFT + x * (RIGHT - LEFT),
      BOTTOM - ((y - data.minimum) / (data.maximum - data.minimum)) * (BOTTOM - TOP)
    ).matrixTransform(matrix);
  const distance = (a, b) => {
    const dx = b.x - a.x,
      dy = b.y - a.y,
      length = dx * dx + dy * dy;
    const t = length ? Math.max(0, Math.min(1, ((clientX - a.x) * dx + (clientY - a.y) * dy) / length)) : 0;
    return Math.hypot(clientX - a.x - t * dx, clientY - a.y - t * dy);
  };
  return data.series
    .filter((line) => line.axis)
    .filter((line) => {
      let before = point(line.points[0]);
      for (const item of line.points.slice(1)) {
        const after = point(item);
        if (distance(before, after) <= radius) return true;
        before = after;
      }
      return false;
    })
    .map((line) => 'xyz'.indexOf(line.axis))
    .sort((a, b) => a - b);
}

export function transitionCurveData(clip, selection, project = {}, { molangClip = null } = {}) {
  const track = clip.tracks[selection.uid],
    keys = track?.[selection.channel] || [];
  const index = keys.findIndex((key) => key.frame === selection.from);
  const segments = channelTransitions(track, selection.channel),
    segment = segments[index];
  if (!segment || segment.to !== selection.to) return null;
  if (segment.type === 'custom' && isDrawingCurve(segment.curve))
    return drawingCurveData(clip, selection, project, keys, index, segment);
  const spline = segment.type === 'catmullrom' || segment.type === 'custom',
    actual = Boolean(molangClip),
    argument = segment.args?.[0];
  const samples = Math.min(
    2048,
    Math.max(
      256,
      typeof argument === 'number' && segment.type.endsWith('elastic') ? Math.ceil(Math.abs(argument) * 16) : 256
    )
  );
  const times = new Set(Array.from({ length: samples + 1 }, (_, i) => i / samples));
  if (segment.type === 'custom' || actual) times.add(1 - 1e-7);
  // Put discontinuities at their actual boundaries, rather than drawing short
  // diagonal ramps between a pair of uniformly spaced samples.
  if (segment.type === 'step' && (argument === undefined || typeof argument === 'number')) {
    const steps = Math.max(2, Math.trunc(argument ?? 2));
    if (steps <= 128)
      for (let i = 1; i < steps; i++) {
        const u = i * (1 / steps);
        times.add(u);
        times.add(Math.min(1, u + Number.EPSILON * 4));
      }
  }
  const series = Array.from({ length: spline || actual ? 3 : 1 }, (_, axis) => ({
    axis: spline || actual ? 'xyz'[axis] : null,
    points: []
  }));
  let sampler, previewProject, previewClip;
  if (spline || actual || typeof argument === 'string') {
    // Sample only this bone/channel in a disposable environment. Plotting must
    // neither advance the live animation's variables nor scan the whole model.
    sampler = createAnimationPoseSampler();
    const previewKeys = spline
      ? keys.slice(Math.max(0, index - 1), index + 3)
      : [
          { frame: segment.from, value: [0, 0, 0] },
          { frame: segment.to, value: [1, 1, 1] }
        ];
    previewProject = {
      formatId: project.formatId,
      groups: [{ uid: selection.uid }],
      molangVariables: project.molangVariables || []
    };
    previewClip = molangClip || {
      uid: clip.uid,
      fps: clip.fps,
      tracks: {
        [selection.uid]: {
          [selection.channel]: previewKeys,
          transitions: { [selection.channel]: spline ? segments : [segment] }
        }
      }
    };
  }
  for (const u of [...times].sort((a, b) => a - b)) {
    const frame = u === 1 ? segment.to : segment.from + (segment.to - segment.from) * u;
    const values = sampler
      ? sampler.sample(previewProject, previewClip, selection.uid, frame)[selection.channel]
      : [easingProgress(segment.type, u, argument)];
    if (sampler?.diagnostics().length || values.some((value) => !Number.isFinite(value))) return { unavailable: true };
    for (let axis = 0; axis < series.length; axis++) series[axis].points.push([u, values[axis]]);
  }
  const values = series.flatMap((line) => line.points.map((point) => point[1]));
  const minimum = Math.min(0, ...values),
    maximum = Math.max(1, ...values);
  return { series, minimum, maximum, spline, actual, stepped: ['hold', 'step'].includes(segment.type) };
}

export function transitionCurveMarkup(data) {
  if (!data) return '';
  if (data.unavailable)
    return '<text class="animation-curve-unavailable" x="200" y="100" text-anchor="middle">ui.animation-curve-unavailable</text>';
  const span = data.maximum - data.minimum;
  const x = (value) => coordinate(LEFT + value * (RIGHT - LEFT));
  const y = (value) => coordinate(BOTTOM - ((value - data.minimum) / span) * (BOTTOM - TOP));
  const label = (value) => Number(value.toPrecision(4));
  const guideValues = data.drawing ? [data.minimum, (data.minimum + data.maximum) / 2, data.maximum] : [0, 1];
  const guides =
    guideValues.map((value) => `<path d="M${LEFT} ${y(value)}H${RIGHT}" />`).join('') +
    [0.25, 0.5, 0.75].map((value) => `<path d="M${x(value)} ${TOP}V${BOTTOM}" />`).join('');
  const lines = data.series
    .map(({ axis, points }) => {
      const finalJump = points.at(-2)?.[0] > 1 - 1e-6 && Math.abs(points.at(-1)[1] - points.at(-2)[1]) > span * 1e-5;
      const path = points
        .map(
          ([u, value], i) =>
            `${i ? (data.stepped || (u === 1 && finalJump) ? `H${x(u)}V` : `L${x(u)} `) : `M${x(u)} `}${y(value)}`
        )
        .join('');
      const ends = [points[0], points.at(-1)]
        .map(([u, value]) => `<circle cx="${x(u)}" cy="${y(value)}" r="2.5" />`)
        .join('');
      return `<g class="animation-curve-series${axis ? ` axis-${axis}` : ''}"${axis ? ` data-curve-series="${axis}"` : ''}><path d="${path}" />${ends}</g>`;
    })
    .join('');
  const absolute = data.spline || data.actual || data.drawing;
  const fits = (data.fitted || [])
    .map(
      ({ axis, points }) =>
        `<path class="animation-curve-fit" data-curve-fit-series="${axis || 'shared'}" d="${points.map(([u, value], i) => `${i ? 'L' : 'M'}${x(u)} ${y(value)}`).join('')}" />`
    )
    .join('');
  const ticks = absolute ? [data.minimum, data.maximum] : [0, 1];
  // Keep the plot's horizontal origin fixed. Labels occupy bands inside the
  // SVG above/below the curves, so long values never extend past its left edge.
  const labels = ticks
    .map((value) => `<text x="8" y="${value === ticks[1] ? 14 : 180}" text-anchor="start">${label(value)}</text>`)
    .join('');
  const legend =
    absolute && !data.shared
      ? ['x', 'y', 'z']
          .map((axis, i) => `<text class="axis-${axis}" x="${RIGHT - 44 + i * 18}" y="12">${axis.toUpperCase()}</text>`)
          .join('')
      : '';
  return `<g class="animation-curve-grid">${guides}</g>
    ${absolute ? '' : `<path class="animation-curve-reference" d="M${x(0)} ${y(0)}L${x(1)} ${y(1)}" />`}
    <g class="animation-curve-labels" translate="no">${labels}<text x="${LEFT}" y="194" text-anchor="middle">${data.timeRange?.[0] ?? 0}</text><text x="${RIGHT}" y="194" text-anchor="middle">${data.timeRange?.[1] ?? 1}</text>${legend}</g>${fits}${lines}`;
}

export function renderTransitionCurve(root, clip, selection, project, options) {
  const svg = root.querySelector('[data-animation-easing-curve] svg');
  if (!svg) return;
  svg.setAttribute('viewBox', `0 0 ${WIDTH} ${HEIGHT}`);
  svg.parentElement.dataset.molangPreview = String(Boolean(options?.molangClip));
  const data = transitionCurveData(clip, selection, project, options);
  const locked = svg.parentElement.dataset;
  if (data && locked.plotMinimum !== undefined) {
    data.minimum = Number(locked.plotMinimum);
    data.maximum = Number(locked.plotMaximum);
  }
  plots.set(svg, data);
  svg.innerHTML = transitionCurveMarkup(data);
  return data;
}
