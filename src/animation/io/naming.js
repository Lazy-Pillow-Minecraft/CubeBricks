import { transliterate } from '../../vendor/transliteration/transliteration.js';

// Generate an identifier without changing the project's display name. Unknown
// characters separate words; a name with no usable transcription is untitled.
export function defaultAnimationName(project) {
  const romanized = transliterate(String(project?.name || ''), { unknown: ' ' });
  const stem =
    romanized
      .toLowerCase()
      .replace(/[^a-z0-9_.-]+/g, '_')
      .replace(/^[_.-]+|[_.-]+$/g, '') || 'untitled';
  const base = `animation.${stem}.animation_`;
  const used = new Set((project?.animations || []).map((clip) => clip.name));
  let index = 1;
  while (used.has(`${base}${index}`)) index++;
  return `${base}${index}`;
}
