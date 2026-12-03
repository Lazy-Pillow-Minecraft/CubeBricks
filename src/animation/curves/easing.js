// GeckoLib's built-in curves. Keep the overshoot and its parameter defaults;
// clamping the result would change Back, Elastic and Bounce animations.
export const EASING_FAMILIES = ['sine', 'quad', 'cubic', 'quart', 'quint', 'expo', 'circ', 'back', 'elastic', 'bounce'];
export const EASING_TYPES = [
  'linear',
  'hold',
  'step',
  'catmullrom',
  ...EASING_FAMILIES.flatMap((name) => ['in', 'out', 'inout'].map((mode) => `ease${mode}${name}`))
];

export function normalizeEasing(value = 'linear') {
  const type = String(value).toLowerCase();
  return type === 'none' ? 'linear' : type;
}
export function easingArgument(type) {
  if (type === 'step') return { value: 2, min: 2, step: 1, label: 'steps' };
  if (type.endsWith('back')) return { value: 1, step: 0.1, label: 'overshoot' };
  if (type.endsWith('elastic')) return { value: 1, step: 0.1, label: 'elasticity' };
  if (type.endsWith('bounce')) return { value: 0.5, step: 0.1, label: 'bounciness' };
  return null;
}

export function easingProgress(type, u, argument) {
  if (type === 'linear') return u;
  type = normalizeEasing(type);
  if (u >= 1) return 1;
  if (type === 'hold') return 0;
  if (type === 'step') {
    const steps = Math.max(2, Math.trunc(argument ?? 2)),
      size = 1 / steps,
      last = (steps - 1) * size;
    // Gecko's final step starts strictly AFTER its boundary.
    if (u > last) return last;
    let index = Math.min(steps - 2, Math.max(0, Math.floor(u / size)));
    if (u < index * size) index--;
    else if (index + 1 < steps - 1 && u >= (index + 1) * size) index++;
    return Math.max(0, index) * size;
  }
  const family = EASING_FAMILIES.find((name) => type.endsWith(name));
  const base = (t) => {
    switch (family) {
      case 'sine':
        return 1 - Math.cos((t * Math.PI) / 2);
      case 'quad':
        return t * t;
      case 'cubic':
        return t ** 3;
      case 'quart':
        return t ** 4;
      case 'quint':
        return t ** 5;
      case 'expo':
        return 2 ** (10 * (t - 1));
      case 'circ':
        return 1 - Math.sqrt(Math.max(0, 1 - t * t));
      case 'back': {
        const n = (argument ?? 1) * 1.70158;
        return t * t * ((n + 1) * t - n);
      }
      case 'elastic':
        return 1 - Math.cos((t * Math.PI) / 2) ** 3 * Math.cos(t * (argument ?? 1) * Math.PI);
      case 'bounce': {
        const n = argument ?? 0.5;
        return Math.min(
          (121 / 16) * t * t,
          (121 / 4) * n * (t - 6 / 11) ** 2 + 1 - n,
          121 * n * n * (t - 9 / 11) ** 2 + 1 - n * n,
          484 * n ** 3 * (t - 10.5 / 11) ** 2 + 1 - n ** 3
        );
      }
      default:
        return t;
    }
  };
  // InOut is one curve over the entire interval, with two half-intervals.
  if (type.startsWith('easeinout')) return u < 0.5 ? base(u * 2) / 2 : 1 - base((1 - u) * 2) / 2;
  return type.startsWith('easeout') ? 1 - base(1 - u) : base(u);
}

// Molang trigonometric functions take degrees, unlike Java/JavaScript.
export function easingFormula(type, u, argument) {
  type = normalizeEasing(type);
  if (type === 'hold') return '0';
  if (type === 'linear') return u;
  const n = argument ?? easingArgument(type)?.value;
  const base = (t) => {
    const square = (x) => `math.pow(${x},2)`;
    if (type.endsWith('sine')) return `(1-math.cos((${t})*90))`;
    if (type.endsWith('quad')) return square(t);
    if (type.endsWith('cubic')) return `math.pow(${t},3)`;
    if (type.endsWith('quart')) return `math.pow(${t},4)`;
    if (type.endsWith('quint')) return `math.pow(${t},5)`;
    if (type.endsWith('expo')) return `math.pow(2,10*((${t})-1))`;
    if (type.endsWith('circ')) return `(1-math.sqrt(math.max(0,1-${square(t)})))`;
    if (type.endsWith('back')) return `(${square(t)}*(((${n})*1.70158+1)*(${t})-(${n})*1.70158))`;
    if (type.endsWith('elastic')) return `(1-math.pow(math.cos((${t})*90),3)*math.cos((${t})*(${n})*180))`;
    if (type.endsWith('bounce'))
      return `math.min(math.min(121/16*${square(t)},121/4*(${n})*${square(`((${t})-6/11)`)}+1-(${n})),math.min(121*${square(n)}*${square(`((${t})-9/11)`)}+1-${square(n)},484*math.pow(${n},3)*${square(`((${t})-10.5/11)`)}+1-math.pow(${n},3)))`;
    return t;
  };
  if (type === 'step') {
    const steps = `math.max(2,math.floor(${n}))`,
      size = `(1/${steps})`,
      last = `((${steps}-1)*${size})`;
    const index = `math.min(${steps}-2,math.max(0,math.floor((${u})/${size})))`;
    const corrected = `(${index}-((${u})<(${index})*${size}?1:0)+((${index})+1<${steps}-1&&(${u})>=((${index})+1)*${size}?1:0))`;
    return `((${u})>${last}?${last}:math.max(0,${corrected})*${size})`;
  }
  if (type.startsWith('easeinout')) return `((${u})<0.5?(${base(`((${u})*2)`)})/2:1-(${base(`((1-(${u}))*2)`)})/2)`;
  return type.startsWith('easeout') ? `(1-(${base(`(1-(${u}))`)}))` : base(u);
}
