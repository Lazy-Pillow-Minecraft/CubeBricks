// Fit the departure from the straight endpoint-to-endpoint path. A sine
// series keeps both endpoints exact without normalizing motion amplitudes.
export const FOURIER_DEFAULTS = Object.freeze({ order: 32, tolerance: 0.01, samples: 512, smoothing: 0 });
export function fourierSettings(settings = {}) {
  const bounded = (key, min, max) =>
    Math.max(
      min,
      Math.min(max, Number.isFinite(Number(settings[key])) ? Number(settings[key]) : FOURIER_DEFAULTS[key])
    );
  return {
    order: Math.trunc(bounded('order', 1, 64)),
    tolerance: bounded('tolerance', 0, 1e6),
    samples: Math.trunc(bounded('samples', 64, 4096)),
    smoothing: bounded('smoothing', 0, 1)
  };
}

export function sampleFourier(coefficients, x) {
  if (x <= 0 || x >= 1) return 0;
  let value = 0;
  for (let i = 0; i < coefficients.length; i++) value += coefficients[i] * Math.sin((i + 1) * Math.PI * x);
  return value;
}

export function fitFourier(sample, settings) {
  const { order, tolerance, samples, smoothing } = fourierSettings(settings);
  const source = Float64Array.from({ length: samples + 1 }, (_, i) => sample(i / samples));
  const count = samples * 2;
  const target = Float64Array.from({ length: count + 1 }, (_, i) => sample(i / count));
  const approximation = new Float64Array(count + 1),
    coefficients = [];
  let error = Math.max(...target.map(Math.abs)),
    best = { coefficients: [], error };
  if (error <= tolerance) return { ...best, order: 0, converged: true };
  for (let harmonic = 1; harmonic <= order; harmonic++) {
    let integral = 0;
    for (let i = 1; i < samples; i++) integral += source[i] * Math.sin((harmonic * Math.PI * i) / samples);
    const coefficient = (integral * (2 / samples)) / (1 + smoothing * harmonic ** 4);
    coefficients.push(coefficient);
    error = 0;
    for (let i = 1; i < count; i++) {
      approximation[i] += coefficient * Math.sin((harmonic * Math.PI * i) / count);
      error = Math.max(error, Math.abs(approximation[i] - target[i]));
    }
    if (error < best.error) best = { coefficients: [...coefficients], error };
    if (error <= tolerance) break;
  }
  return { ...best, order: best.coefficients.length, converged: best.error <= tolerance };
}

const number = (value) => {
  const [mantissa, exponent] = String(value).split('e');
  return exponent === undefined ? mantissa : `(${mantissa}*math.pow(10,${Number(exponent)}))`;
};
export function fourierExpression(coefficients, x = 'x') {
  const terms = coefficients.flatMap((value, i) =>
    value === 0 ? [] : [`(${number(value)})*math.sin(${(i + 1) * 180}*(${x}))`]
  );
  return terms.length ? `((${x})<=0||(${x})>=1?0:(${terms.join('+')}))` : '0';
}
