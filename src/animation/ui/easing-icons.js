import { EASING_FAMILIES, normalizeEasing } from '../curves/easing.js';

export const EASING_BUTTON_FAMILIES = [
  'custom',
  'linear',
  'step',
  'sine',
  'quad',
  'cubic',
  'quart',
  'quint',
  'expo',
  'circ',
  'back',
  'elastic',
  'bounce',
  'catmullrom',
  'hold'
];
export const EASING_MODES = ['in', 'out', 'inout'];
const urls = Object.fromEntries(
  [...EASING_BUTTON_FAMILIES, ...EASING_MODES].map((name) => [
    name,
    new URL(`../../assets/ui-icons/easing-${name}.svg`, import.meta.url).href
  ])
);
const badges = Object.fromEntries(
  ['sine', 'circ', 'expo'].map((name) => [
    name,
    { url: new URL(`../../assets/ui-icons/easing-badge-${name}.svg`, import.meta.url).href }
  ])
);
for (const [index, name] of ['quad', 'cubic', 'quart', 'quint'].entries()) badges[name] = { text: String(index + 2) };

export function easingFamily(type) {
  type = normalizeEasing(type);
  return EASING_FAMILIES.find((family) => type.endsWith(family)) || type;
}
export function easingMode(type) {
  return type.startsWith('easeinout') ? 'inout' : type.startsWith('easeout') ? 'out' : 'in';
}
export const easingIconUrl = (type) => urls[type] || urls[easingFamily(type)] || urls.linear;
export const easingIconStyle = (type) => `--easing-icon:url(${JSON.stringify(easingIconUrl(type))})`;
// Timeline connectors identify the active custom editor. The family selector
// keeps its original custom-curve icon regardless of the current editor mode.
const customTimelineIcons = {
  function: new URL('../../assets/ui-icons/easing-molang.svg', import.meta.url).href,
  bezier: new URL('../../assets/ui-icons/easing-bezier.svg', import.meta.url).href,
  curve: new URL('../../assets/ui-icons/easing-curve.svg', import.meta.url).href
};
export const timelineEasingIconUrl = (segment, molang = true) =>
  segment.type === 'custom'
    ? customTimelineIcons[segment.curve?.editorMode] || (molang ? customTimelineIcons.function : urls.custom)
    : easingIconUrl(segment.type);
// Family badges decorate timeline symbols only; selector buttons use the
// original full-size icon without a badge.
export const easingBadge = (type) => badges[easingFamily(type)] || null;
