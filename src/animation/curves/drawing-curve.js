import { fitFourier, fourierSettings, fourierExpression, sampleFourier } from './fourier-fit.js';

export const CUSTOM_CURVE_MODES = ['function', 'bezier', 'curve'];
export const isDrawingCurve = (curve) => ['bezier', 'curve'].includes(curve?.editorMode);
const fits = new WeakMap(),
  splines = new WeakMap(),
  curveFits = new WeakMap(),
  expressions = new WeakMap();
const linearDefinition = (mode) =>
  mode === 'bezier'
    ? {
        handles: [
          [1 / 3, 0],
          [2 / 3, 0]
        ]
      }
    : {
        points: [
          [0, 0],
          [1, 0]
        ]
      };
export const drawingProfile = (curve) => curve.drawings?.[curve.editorMode];
export const drawingShared = (curve) => drawingProfile(curve)?.shared !== false;
export const drawingDefinition = (curve, axis = 0) => {
  const profile = drawingProfile(curve);
  return (profile?.shared === false ? profile.axes?.[axis] : profile?.common) || profile?.common;
};
export function scaleDrawingDefinition(definition, multiplier) {
  const result = { ...definition };
  for (const key of ['handles', 'points'])
    if (definition[key]) result[key] = definition[key].map(([x, y]) => [x, y * multiplier]);
  return result;
}
export function actualDrawingDefinition(curve, axis, endpoints) {
  const definition = drawingDefinition(curve, axis);
  return drawingShared(curve)
    ? scaleDrawingDefinition(definition, endpoints[1][axis] - endpoints[0][axis])
    : definition;
}

export function setDrawingMode(curve, editorMode) {
  const next = { ...curve, editorMode };
  if (editorMode === 'function' || next.drawings?.[editorMode]) return next;
  next.drawings = {
    ...curve.drawings,
    [editorMode]: { shared: true, common: linearDefinition(editorMode), axes: [], settings: fourierSettings() }
  };
  return next;
}
function withProfile(curve, profile) {
  return { ...curve, drawings: { ...curve.drawings, [curve.editorMode]: profile } };
}
export function setDrawingShared(curve, shared, endpoints = null) {
  const profile = drawingProfile(curve);
  return withProfile(curve, {
    ...profile,
    shared,
    ...(!shared && !profile.separateInitialized
      ? {
          axes: [0, 1, 2].map((axis) =>
            scaleDrawingDefinition(profile.common, endpoints ? endpoints[1][axis] - endpoints[0][axis] : 1)
          ),
          separateInitialized: true
        }
      : {})
  });
}
export function setDrawingDefinition(curve, axis, definition) {
  const profile = drawingProfile(curve);
  if (profile.shared !== false) return withProfile(curve, { ...profile, common: definition });
  const axes = [...profile.axes];
  axes[axis] = definition;
  return withProfile(curve, { ...profile, axes });
}
export function setDrawingSettings(curve, patch) {
  const profile = drawingProfile(curve);
  return withProfile(curve, { ...profile, settings: fourierSettings({ ...profile.settings, ...patch }) });
}
export function resetDrawing(curve, axis) {
  return setDrawingDefinition(curve, axis, {
    ...drawingDefinition(curve, axis),
    ...linearDefinition(curve.editorMode)
  });
}

const cubic = (a, b, t) => 3 * (1 - t) ** 2 * t * a + 3 * (1 - t) * t * t * b + t ** 3;
export function drawingSpline(definition) {
  if (splines.has(definition)) return splines.get(definition);
  const byX = new Map([
    [0, 0],
    [1, 0]
  ]);
  for (const [x, y] of (definition.points || []).slice(0, 128))
    if (Number.isFinite(x) && Number.isFinite(y) && x > 0 && x < 1) byX.set(x, y);
  const points = [...byX].sort((a, b) => a[0] - b[0]),
    n = points.length;
  const second = new Float64Array(n),
    rhs = new Float64Array(n);
  // Natural cubic spline, solved as a tridiagonal system; authored points
  // interpolate exactly and the horizontal coordinate remains unambiguous.
  for (let i = 1; i < n - 1; i++) {
    const previous = points[i][0] - points[i - 1][0],
      next = points[i + 1][0] - points[i][0];
    const fraction = previous / (previous + next),
      pivot = fraction * second[i - 1] + 2;
    second[i] = (fraction - 1) / pivot;
    const slope = (points[i + 1][1] - points[i][1]) / next - (points[i][1] - points[i - 1][1]) / previous;
    rhs[i] = ((6 * slope) / (previous + next) - fraction * rhs[i - 1]) / pivot;
  }
  for (let i = n - 2; i >= 0; i--) second[i] = second[i] * second[i + 1] + rhs[i];
  const result = { points, second };
  splines.set(definition, result);
  return result;
}

export function sampleDrawing(definition, mode, x) {
  if (!definition || x <= 0 || x >= 1) return 0;
  if (mode === 'bezier') {
    const [a, b] = definition.handles;
    let low = 0,
      high = 1;
    for (let i = 0; i < 36; i++) {
      const middle = (low + high) / 2;
      if (cubic(a[0], b[0], middle) < x) low = middle;
      else high = middle;
    }
    const t = (low + high) / 2;
    return 3 * (1 - t) ** 2 * t * a[1] + 3 * (1 - t) * t * t * b[1];
  }
  const { points, second } = drawingSpline(definition);
  let low = 0,
    high = points.length - 1;
  while (high - low > 1) {
    const middle = (low + high) >>> 1;
    if (points[middle][0] > x) high = middle;
    else low = middle;
  }
  const width = points[high][0] - points[low][0],
    a = (points[high][0] - x) / width,
    b = (x - points[low][0]) / width;
  return (
    a * points[low][1] +
    b * points[high][1] +
    (((a ** 3 - a) * second[low] + (b ** 3 - b) * second[high]) * width ** 2) / 6
  );
}

export function drawingFit(curve, axis = 0) {
  // Authoring changes replace curve/profile objects. Keep both fitting and
  // source generation outside the animation frame's allocation-heavy path.
  let byAxis = curveFits.get(curve);
  if (!byAxis) curveFits.set(curve, (byAxis = []));
  if (byAxis[axis]) return byAxis[axis];
  const definition = drawingDefinition(curve, axis),
    settings = fourierSettings(drawingProfile(curve)?.settings);
  if (!definition) return (byAxis[axis] = { coefficients: [], order: 0, error: 0, converged: true });
  let cached = fits.get(definition);
  if (!cached) fits.set(definition, (cached = new Map()));
  const key = `${curve.editorMode}:${JSON.stringify(settings)}`;
  if (!cached.has(key)) {
    if (cached.size >= 4) cached.delete(cached.keys().next().value);
    cached.set(
      key,
      fitFourier((x) => sampleDrawing(definition, curve.editorMode, x), settings)
    );
  }
  return (byAxis[axis] = cached.get(key));
}
export function drawingExpression(curve, axis, x = 'x') {
  const fit = drawingFit(curve, axis);
  let sources = expressions.get(fit);
  if (!sources) expressions.set(fit, (sources = new Map()));
  if (!sources.has(x)) {
    if (sources.size >= 8) sources.delete(sources.keys().next().value);
    sources.set(x, fourierExpression(fit.coefficients, x));
  }
  return sources.get(x);
}
export const fittedDrawing = (curve, axis, x) => sampleFourier(drawingFit(curve, axis).coefficients, x);
