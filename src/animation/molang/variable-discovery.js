import { ANIMATION_CHANNELS } from '../channels.js';
import { curveExpressions } from '../curves/custom-curve.js';
import { molangTokens } from '../../common/molang/syntax.js';
import { molangVariableField, normalizeMolangVariables } from '../../common/molang/variables.js';
import { isOfficialMolangField } from '../../common/molang/official-fields.js';

// Inspect expression-bearing fields only. Animation names, bone names, quoted
// strings and comments must never become preview variable bindings.
function* animationSources(clips) {
  function* values(value) {
    if (typeof value === 'string') yield value;
    else if (value && typeof value === 'object') for (const child of Object.values(value)) yield* values(child);
  }
  for (const clip of clips) {
    for (const track of Object.values(clip.tracks || {}))
      for (const channel of ANIMATION_CHANNELS) {
        for (const key of track[channel] || []) {
          yield* values(key.value);
          yield* values(key.pre);
        }
        for (const segment of track.transitions?.[channel] || []) {
          yield* values(segment.args);
          yield* curveExpressions(segment.curve);
        }
      }
    const source = clip.native?.animation || {};
    for (const field of ['blend_weight', 'anim_time_update', 'start_delay', 'loop_delay', 'timeline'])
      yield* values(source[field]);
    for (const bone of Object.values(source.bones || {}))
      for (const channel of ANIMATION_CHANNELS) yield* values(bone[channel]);
    for (const effects of Object.values(source.particle_effects || {}))
      for (const effect of Array.isArray(effects) ? effects : [effects]) yield* values(effect?.pre_effect_script);
  }
}

export function collectAnimationVariables(clips, existing = []) {
  const seen = new Set(existing.map((row) => molangVariableField(row.field).name).filter(Boolean));
  const added = [],
    scanned = new Set();
  for (const source of animationSources(clips)) {
    if (scanned.has(source) || source.length > 16384) continue;
    scanned.add(source);
    for (const token of molangTokens(source)) {
      if (!['variable', 'query', 'context'].includes(token.kind)) continue;
      const { name } = molangVariableField(token.text);
      if (!name || seen.has(name) || isOfficialMolangField(name)) continue;
      // A custom query call needs a host function, not a numeric test binding.
      if (token.kind === 'query' && /^\s*\(/.test(source.slice(token.end))) continue;
      seen.add(name);
      if (existing.length + added.length >= 256) return [...existing, ...normalizeMolangVariables(added)];
      added.push({ field: name, name: name.slice(name.indexOf('.') + 1), value: 0 });
    }
  }
  return added.length ? [...existing, ...normalizeMolangVariables(added)] : existing;
}
