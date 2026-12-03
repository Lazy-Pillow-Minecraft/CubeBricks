const LIBRARY_URL = new URL('../assets/bedrock-particles/library.json', import.meta.url);
const ASSET_ROOT = new URL('../assets/bedrock-particles/', import.meta.url);
let libraryPromise;

export function loadVanillaParticles() {
  return (libraryPromise ||= fetch(LIBRARY_URL)
    .then((response) => {
      if (!response.ok) throw Error('Could not load bundled Bedrock particles');
      return response.json();
    })
    .catch((error) => {
      libraryPromise = null;
      throw error;
    }));
}

export function particleResources(project, vanilla = {}) {
  const custom = project.formatData?.particleResources || {};
  const entity = custom.entity || project.formatData?.identifier || project.formatData?.entityIdentifier;
  const aliases = { ...vanilla.aliases?.[entity], ...custom.aliases };
  return {
    resolve: (identifier) => custom.effects?.[identifier] || vanilla.effects?.[identifier],
    identifier: (name) => aliases[name] || (custom.effects?.[name] || vanilla.effects?.[name] ? name : null),
    texture(path) {
      if (custom.textures?.[path]) return custom.textures[path];
      const basename = path?.split('/').at(-1);
      if (custom.textures?.[basename]) {
        const matches = new Set(
          Object.values(custom.effects || {})
            .map((data) => data.particle_effect?.description?.basic_render_parameters?.texture)
            .filter((name) => name?.split('/').at(-1) === basename)
        );
        if (matches.size === 1) return custom.textures[basename];
      }
      const file = vanilla.textures?.[path];
      return file ? new URL(file, ASSET_ROOT).href : null;
    }
  };
}

// Imported through the existing animation import button. Keep dependencies in
// the project so cbmodel transfers remain self-contained. No particle manager UI.
export function collectParticleDocuments(documents, previous = {}) {
  const result = structuredClone(previous);
  result.effects ||= {};
  result.aliases ||= {};
  result.textures ||= {};
  let count = 0;
  for (const data of documents) {
    const effect = data?.particle_effect;
    if (effect?.description?.identifier && effect.components && typeof effect.components === 'object') {
      result.effects[effect.description.identifier] = structuredClone(data);
      count++;
    }
    const entity = data?.['minecraft:client_entity']?.description;
    if (entity?.particle_effects) {
      result.entity = entity.identifier;
      for (const [name, identifier] of Object.entries(entity.particle_effects))
        if (typeof identifier === 'string') result.aliases[name] = identifier;
      count++;
    }
  }
  return { resources: result, count };
}

export function textureResourceKey(filename) {
  return String(filename)
    .replace(/\\/g, '/')
    .replace(/^.*?(?=textures\/)/, '')
    .replace(/\.(png|tga|jpg|jpeg|webp)$/i, '');
}
