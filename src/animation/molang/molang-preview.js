import { exportBedrockAnimations, importBedrockAnimations } from '../io/bedrock.js';

export const canPreviewExportedMolang = (project) =>
  ['bedrock_entity', 'bedrock_block'].includes(project.formatId) && !project.formatData?.geckoLib;

// Run the real JSON writer/reader so pre/post compensation, native splines,
// coordinate signs and unchanged imported channels follow the export path.
// Disposable bone names avoid geometry conversion and never enter the project.
export function createExportedMolangClip(clip, variables = []) {
  const reserved = new Set(Object.keys(clip.native?.animation?.bones || {})),
    names = new Map();
  let index = 0;
  for (const uid of Object.keys(clip.tracks)) {
    let name;
    do {
      name = `cb_preview_${index++}`;
    } while (reserved.has(name));
    names.set(uid, name);
  }
  const project = { groups: [...names].map(([uid, name]) => ({ uid, name })) };
  const document = exportBedrockAnimations([clip], names, 'preview', { gecko: false, variables });
  const [result] = importBedrockAnimations(JSON.parse(JSON.stringify(document)), project, names, clip.fps);
  // Keep the random seed and diagnostic locations stable when switching paths.
  result.uid = clip.uid;
  result.name = clip.name;
  return result;
}

export function createMolangPreviewCache() {
  let previous = null;
  return {
    clear() {
      previous = null;
    },
    get(clip, revision, variables) {
      if (previous?.source === clip && previous.revision === revision && previous.variables === variables)
        return previous;
      previous = { source: clip, revision, variables, clip: null, error: null };
      try {
        previous.clip = createExportedMolangClip(clip, variables);
      } catch (error) {
        previous.error = error;
      }
      return previous;
    }
  };
}
