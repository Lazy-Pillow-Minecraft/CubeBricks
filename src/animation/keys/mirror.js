import { flipDirectionalName } from '../../common/core/directional-names.js';
import { copyAnimationKeys } from './clipboard.js';
import { expandAnimationKeySelection } from '../timeline/selection.js';
import { mirrorAnimationKey, mirrorAnimationCurve } from './mirror-curves.js';

const SIGNS = Object.freeze({ position: [-1, 1, 1], rotation: [1, -1, -1], scale: [1, 1, 1] });
const foldedName = (value) => String(value).toLowerCase();

function mirrorTargets(project, selection) {
  const byName = new Map(),
    targets = new Map();
  for (const group of project.groups) {
    const name = foldedName(group.name);
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push(group);
  }
  for (const uid of new Set(selection.map((key) => key.uid))) {
    const group = project.getNode(uid);
    if (group?.type !== 'group') continue;
    const name = foldedName(flipDirectionalName(group.name, 'x'));
    if (name === foldedName(group.name)) continue;
    const candidates = (byName.get(name) || []).filter((target) => target.uid !== uid);
    let target = candidates.length === 1 ? candidates[0] : null;
    if (candidates.length > 1) {
      // Duplicate names in separate limbs/rigs must not overwrite an arbitrary
      // group. Prefer the corresponding mirrored ancestor path; skip ambiguity.
      const path = project.getGroupChain(uid).map((parent) => foldedName(flipDirectionalName(parent.name, 'x')));
      const matches = candidates.filter((candidate) => {
        const chain = project.getGroupChain(candidate.uid);
        return chain.length === path.length && chain.every((parent, index) => foldedName(parent.name) === path[index]);
      });
      if (matches.length === 1) target = matches[0];
    }
    if (target) targets.set(uid, target.uid);
  }
  return targets;
}

export function canMirrorAnimationKeys(project, clip, selection) {
  return Boolean(clip && mirrorTargets(project, expandAnimationKeySelection(selection, clip)).size);
}

export function planMirrorAnimationKeys(project, clip, selection) {
  const result = { keys: [], segments: [] };
  if (!clip) return result;
  const targets = mirrorTargets(project, selection),
    packet = copyAnimationKeys(project, clip, selection);
  // Capture every selected source before writing: selecting both sides performs
  // a mirrored exchange, independent of selection order or destination overlap.
  for (const group of packet?.groups || []) {
    const uid = targets.get(group.uid);
    if (!uid) continue;
    for (const [channel, data] of Object.entries(group.channels)) {
      const signs = SIGNS[channel];
      for (const key of data.keys) result.keys.push({ uid, channel, key: mirrorAnimationKey(key, signs) });
      for (const segment of data.segments)
        result.segments.push({
          uid,
          channel,
          segment: { ...segment, ...(segment.curve ? { curve: mirrorAnimationCurve(segment.curve, signs) } : {}) }
        });
    }
  }
  return result;
}
