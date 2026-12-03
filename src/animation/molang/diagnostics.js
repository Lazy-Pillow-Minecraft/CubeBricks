import { ANIMATION_CHANNELS } from '../channels.js';
import { curveExpressions } from '../curves/custom-curve.js';
import { createMolangInspector } from '../../common/molang/inspect.js';
import { molangVariableEnvironment } from '../../common/molang/variables.js';

const EMPTY = Object.freeze([]);

export function animationExpressionChanged(before, after) {
  return after.some(
    (value, axis) => value !== before?.[axis] && (typeof value === 'string' || typeof before?.[axis] === 'string')
  );
}

export function createAnimationDiagnostics() {
  let cache = new WeakMap(),
    environmentRows,
    environmentSignature = '';
  let lastBase, lastParticles, mergedParticles;
  let externalExpressions = [];
  let inspect = createMolangInspector({
    queries: {
      anim_time: 0,
      life_time: 0,
      delta_time: 0,
      key_frame_lerp_time: 0
    }
  });
  function scan(clip) {
    const issues = [],
      sources = new Set();
    function check(source, location) {
      if (typeof source !== 'string' || sources.has(source) || issues.length >= 32) return;
      sources.add(source);
      for (const issue of inspect(source))
        if (issues.length < 32) issues.push({ ...issue, location: { clip: clip.uid, ...location } });
    }
    for (const field of ['blend_weight', 'anim_time_update']) check(clip.native?.animation?.[field], { field });
    for (const binding of externalExpressions) check(binding.source, { field: binding.name });
    for (const [bone, track] of Object.entries(clip.tracks))
      for (const channel of ANIMATION_CHANNELS) {
        for (const key of track[channel] || [])
          for (const side of ['value', 'pre'])
            for (const [axis, source] of (key[side] || []).entries())
              check(source, { bone, channel, axis, frame: key.frame });
        for (const segment of track.transitions?.[channel] || [])
          for (const source of [...(segment.args || []), ...curveExpressions(segment.curve)])
            check(source, { bone, channel, frame: segment.from });
      }
    return Object.freeze(issues);
  }
  return {
    withParticles(base, particles) {
      if (!particles?.length) return base;
      if (lastBase !== base || lastParticles !== particles) {
        lastBase = base;
        lastParticles = particles;
        mergedParticles = [...base, ...particles];
      }
      return mergedParticles;
    },
    setEnvironment(rows) {
      if (environmentRows === rows) return;
      environmentRows = rows;
      const external = molangVariableEnvironment(rows);
      if (environmentSignature === external.signature) return;
      environmentSignature = external.signature;
      externalExpressions = [...external.expressions, ...external.temporaries];
      inspect = createMolangInspector({
        queries: { anim_time: 0, life_time: 0, delta_time: 0, key_frame_lerp_time: 0, ...external.queries },
        context: external.context
      });
      cache = new WeakMap();
    },
    invalidate(clip) {
      if (clip) cache.delete(clip);
    },
    get(clip, live = EMPTY) {
      if (!clip) return EMPTY;
      let entry = cache.get(clip);
      if (!entry) {
        entry = { static: scan(clip), live: null, merged: EMPTY };
        cache.set(clip, entry);
      }
      if (entry.live !== live) {
        entry.live = live;
        const issues = new Map();
        for (const issue of [...entry.static, ...live]) {
          if (issue.location?.clip && issue.location.clip !== clip.uid) continue;
          issues.set(`${issue.code}:${issue.source}:${issue.detail}`, issue);
        }
        entry.merged = Object.freeze([...issues.values()].slice(0, 32));
      }
      return entry.merged;
    }
  };
}
