const PREFIXES = [
  ['Missing particle alias or definition: ', 'ui.particles-missing-alias'],
  ['Missing particle effect: ', 'ui.particles-missing-effect'],
  ['Missing particle locator: ', 'ui.particles-missing-locator'],
  ['Missing particle texture: ', 'ui.particles-missing-texture'],
  ['Unsupported particle component: ', 'ui.particles-unsupported-component']
];
const EXACT = new Map([
  [
    'Particle terrain checks require a game-world provider; editor preview has no Minecraft blocks',
    'ui.particles-no-terrain'
  ],
  ['Dynamic Minecraft item/block atlas uses a neutral texture in editor preview', 'ui.particles-dynamic-atlas'],
  ['Bound parametric particles require emitter_local_space.position', 'ui.particles-parametric-local'],
  ['Particle emitter limit reached', 'ui.particles-emitter-limit'],
  ['Could not load bundled Bedrock particles', 'ui.particles-library-failed']
]);

export function formatParticleDiagnostic(issue, t) {
  const detail = String(issue.detail || '');
  if (EXACT.has(detail)) return t(EXACT.get(detail));
  for (const [prefix, key] of PREFIXES) if (detail.startsWith(prefix)) return t(key, [detail.slice(prefix.length)]);
  return t('ui.particles-preview-warning', [detail]);
}
