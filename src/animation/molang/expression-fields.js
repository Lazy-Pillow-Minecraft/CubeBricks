import { ANIMATION_CHANNELS } from '../channels.js';
import { curveFunctionSources } from '../curves/curve-function-sources.js';
import { isDrawingCurve } from '../curves/drawing-curve.js';

// Mutable expression locations in a cloned animation. Do not walk arbitrary
// JSON: names, resource IDs, timestamps and numeric geometry are not Molang.
export function* animationExpressionFields(clips, { materialize = false } = {}) {
  function* values(owner, key, active = true, curve = null) {
    const value = owner?.[key];
    if (typeof value === 'string') yield { owner, key, active, curve };
    else if (value && typeof value === 'object')
      for (const key of Object.keys(value)) yield* values(value, key, active, curve);
  }
  function* curveFields(curve) {
    if (!curve || isDrawingCurve(curve)) return;
    if (materialize && curve.generated && curve.source) Object.assign(curve, curveFunctionSources(curve));
    if (curve.expressions)
      for (const key of Object.keys(curve.expressions))
        yield* values(
          curve.expressions,
          key,
          curve.shared === false || (curve.sharedExpression === undefined && key === '0'),
          curve
        );
    yield* values(curve, 'sharedExpression', curve.shared !== false, curve);
    yield* sourceFields(curve.source);
  }
  function* sourceFields(source) {
    if (!source) return;
    for (const point of source.points || []) yield* values(point, 'value');
    yield* values(source, 'args');
    yield* sourceFields(source.source);
    yield* curveFields(source.curve);
  }
  for (const clip of clips) {
    for (const track of Object.values(clip.tracks || {}))
      for (const channel of ANIMATION_CHANNELS) {
        for (const key of track[channel] || []) {
          yield* values(key, 'value');
          yield* values(key, 'pre');
        }
        for (const segment of track.transitions?.[channel] || []) {
          yield* values(segment, 'args');
          yield* curveFields(segment.curve);
        }
      }
    const source = clip.native?.animation;
    if (!source) continue;
    for (const key of ['blend_weight', 'anim_time_update', 'start_delay', 'loop_delay', 'timeline'])
      yield* values(source, key);
    // Bound bones are already represented by the editable tracks. Keep native
    // copies synchronized, but do not count these duplicate backup expressions.
    const bound = new Set(Object.values(clip.native.bindings || {}));
    for (const [name, bone] of Object.entries(source.bones || {}))
      for (const channel of ANIMATION_CHANNELS) yield* values(bone, channel, !bound.has(name));
    for (const effects of Object.values(source.particle_effects || {}))
      for (const effect of Array.isArray(effects) ? effects : [effects]) yield* values(effect, 'pre_effect_script');
  }
}
