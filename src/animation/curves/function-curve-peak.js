import { molangTokens } from '../../common/molang/syntax.js';
import { MolangRuntime } from '../../common/molang/runtime.js';

export const CURVE_PEAK_STEPS = 32;
export const CURVE_PEAK_REFINEMENTS = 4;
export const CURVE_ENDPOINT_TOLERANCE = 64 * Number.EPSILON;
export const CURVE_ENDPOINT_PROBE = (3 - Math.sqrt(5)) / 2;
export const matchingCurveEndpoints = (first, last, middle, probe) =>
  Math.abs(last - first) <=
  CURVE_ENDPOINT_TOLERANCE * Math.max(Math.abs(last - first), Math.abs(middle - first), Math.abs(probe - first));

export function sampledCurvePeak(read, first) {
  let maximum = first,
    minimum = first,
    best = 0,
    minimumAt = 0;
  for (let i = 1; i < CURVE_PEAK_STEPS; i++) {
    const value = read(i / CURVE_PEAK_STEPS);
    if (!Number.isFinite(value)) return NaN;
    if (value >= maximum) {
      maximum = value;
      best = i / CURVE_PEAK_STEPS;
    }
    if (value <= minimum) {
      minimum = value;
      minimumAt = i / CURVE_PEAK_STEPS;
    }
  }
  const direction = maximum > first || minimum === first ? 1 : -1;
  if (direction < 0) best = minimumAt;
  let peak = direction > 0 ? maximum - first : first - minimum;
  let step = 1 / CURVE_PEAK_STEPS;
  for (let i = 0; i < CURVE_PEAK_REFINEMENTS && peak > 0; i++, step /= 4) {
    const left = direction * (read(Math.max(0, best - step)) - first),
      right = direction * (read(Math.min(1, best + step)) - first);
    const denominator = left - 2 * peak + right;
    const position =
      denominator < 0
        ? Math.max(0, Math.min(1, best + Math.max(-step, Math.min(step, (0.5 * step * (left - right)) / denominator))))
        : best;
    const value = direction * (read(position) - first);
    if (![left, right, value].every(Number.isFinite)) return NaN;
    if (value > peak) {
      peak = value;
      best = position;
    }
  }
  return peak;
}

// Only self-contained deterministic functions can cache their normalization.
// Queries/variables retain their live values, including during native export.
const profiles = new Map();
let runtime;
export function constantCurveProfile(program) {
  if (profiles.has(program)) return profiles.get(program);
  const tokens = molangTokens(program).filter((token) => !['space', 'comment'].includes(token.kind));
  const assigned = new Set(
    tokens
      .filter((token, i) => token.kind === 'temp' && tokens[i + 1]?.text === '=')
      .map((token) => token.text.toLowerCase().replace(/^t\./, 'temp.'))
  );
  let dynamic = tokens.some(
    (token) =>
      ['variable', 'context', 'array', 'name'].includes(token.kind) ||
      (token.kind === 'query' && !/^(query|q)\.key_frame_lerp_time$/i.test(token.text)) ||
      (token.kind === 'temp' && !assigned.has(token.text.toLowerCase().replace(/^t\./, 'temp.'))) ||
      /^math\.(random|random_integer|die_roll|die_roll_integer)$/i.test(token.text) ||
      token.text.toLowerCase() === 'this'
  );
  const initialized = new Set(),
    pending = new Set();
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.kind === 'temp') {
      const name = token.text.toLowerCase().replace(/^t\./, 'temp.');
      if (tokens[i + 1]?.text === '=') pending.add(name);
      else if (!initialized.has(name)) dynamic = true;
    }
    if (token.text === ';') {
      pending.forEach((name) => initialized.add(name));
      pending.clear();
    }
  }
  let profile = null;
  if (!dynamic) {
    runtime ||= new MolangRuntime();
    runtime.clearDiagnostics();
    const read = (x) => {
      runtime.setQueries({ key_frame_lerp_time: x });
      return runtime.evaluate(program, { fallback: NaN });
    };
    const first = read(0),
      last = read(1),
      middle = read(0.5),
      probe = read(CURVE_ENDPOINT_PROBE);
    if ([first, last, middle, probe].every(Number.isFinite)) {
      const closed = matchingCurveEndpoints(first, last, middle, probe);
      let peak = 0;
      if (closed) {
        let best = 0,
          minimum = 0,
          minimumAt = 0;
        for (let i = 1; i < CURVE_PEAK_STEPS; i++) {
          const value = read(i / CURVE_PEAK_STEPS) - first;
          if (!Number.isFinite(value)) {
            peak = NaN;
            break;
          }
          if (value > peak) {
            peak = value;
            best = i / CURVE_PEAK_STEPS;
          }
          if (value < minimum) {
            minimum = value;
            minimumAt = i / CURVE_PEAK_STEPS;
          }
        }
        // Keep the positive peak rule. For a curve wholly below its start,
        // scale by the trough's magnitude without reversing its direction.
        const direction = peak > 0 || minimum === 0 ? 1 : -1;
        if (direction < 0 && Number.isFinite(peak)) {
          peak = -minimum;
          best = minimumAt;
        }
        // Refine the strongest sampled peak. This keeps smooth off-grid peaks
        // accurate without repeating the search for every rendered frame.
        let left = Math.max(0, best - 1 / CURVE_PEAK_STEPS),
          right = Math.min(1, best + 1 / CURVE_PEAK_STEPS);
        const ratio = (Math.sqrt(5) - 1) / 2;
        const valueAt = (x) => direction * (read(x) - first);
        let a = right - ratio * (right - left),
          b = left + ratio * (right - left),
          fa = valueAt(a),
          fb = valueAt(b);
        for (let i = 0; i < 28 && Number.isFinite(peak); i++) {
          peak = Math.max(peak, fa, fb);
          if (fa < fb) {
            left = a;
            a = b;
            fa = fb;
            b = left + ratio * (right - left);
            fb = valueAt(b);
          } else {
            right = b;
            b = a;
            fb = fa;
            a = right - ratio * (right - left);
            fa = valueAt(a);
          }
        }
      }
      if (!runtime.diagnostics.length && Number.isFinite(peak)) profile = { first, last, closed, peak };
    }
  }
  if (profiles.size >= 256) profiles.delete(profiles.keys().next().value);
  profiles.set(program, profile);
  return profile;
}
