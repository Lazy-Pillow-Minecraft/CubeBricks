import { CubeBricksProject, exportBlockbench } from '../../model.js';
import { constrainProject } from '../../common/core/format-constraints.js';
import { modelFormatRegistry } from '../../common/config/model-formats.js';
import { bedrockBoneNames } from '../../model/formats/bedrock-bones.js';
import { importBedrockAnimations, exportBedrockAnimations } from './bedrock.js';
import { exportJavaAnimations } from './java-export.js';
import { javaClassName } from '../../model/formats/modded-java.js';
import { showAppChoice } from '../../screen/prompt-dialog.js';
import { collectParticleDocuments, textureResourceKey } from '../../particles/resources.js';
import { androidFiles, saveAndroidFile } from '../../mobile/files.js';

function exportedNames(project) {
  const snapshot = JSON.parse(JSON.stringify(project));
  snapshot.elements = snapshot.elements.filter((element) => !element.subdivisionOwnerUid);
  const model = new CubeBricksProject(snapshot);
  constrainProject(model);
  return bedrockBoneNames(exportBlockbench(model)).names;
}

export function createAnimationAssets({ state, $, activeClip, onImported, onResourcesImported = () => {}, toast }) {
  function requireModel() {
    if (
      state.projectHomeActive ||
      !state.project.groups.length ||
      !modelFormatRegistry.resolve(state.project.formatId)?.capabilities.animation
    )
      throw Error('ui.animation-requires-model');
  }
  function importDocuments(documents, textures = {}) {
    requireModel();
    const names = exportedNames(state.project);
    const clips = documents
      .filter((data) => data?.animations)
      .flatMap((data) => importBedrockAnimations(data, state.project, names));
    const dependencies = collectParticleDocuments(documents, state.project.formatData.particleResources);
    Object.assign(dependencies.resources.textures, textures);
    if (!clips.length && !dependencies.count && !Object.keys(textures).length) throw Error('ui.animation-invalid-file');
    const resources = dependencies.count || Object.keys(textures).length ? dependencies.resources : null;
    if (!clips.length) {
      onResourcesImported(resources);
      toast('ui.particles-resources-imported');
      return [];
    }
    const used = new Set(state.project.animations.map((clip) => clip.name));
    for (const clip of clips) {
      const base = clip.name;
      let suffix = 2;
      while (used.has(clip.name)) clip.name = `${base}${suffix++}`;
      used.add(clip.name);
    }
    onImported(clips, resources);
    toast('ui.animation-imported');
    return clips;
  }
  function report(error, fallback) {
    toast(String(error.message).startsWith('ui.') ? error.message : fallback);
  }
  async function exportAnimations() {
    try {
      requireModel();
      const project = state.project;
      if (!project.animations.length) return;
      let clips = [activeClip() || project.animations[0]];
      if (project.animations.length > 1) {
        const choice = await showAppChoice({
          title: 'ui.animation-export',
          message: 'ui.animation-export-scope',
          buttons: ['ui.animation-export-current', 'ui.animation-export-all', 'ui.cancel'],
          cancelIndex: 2
        });
        if (choice.index === 2 || state.project !== project) return;
        if (choice.index === 1) clips = project.animations;
      }
      const java = project.formatId === 'modded_entity';
      const name = java
        ? `${javaClassName(project.name)}Animations`
        : `${String(project.name || 'model').replace(/[\\/:*?"<>|]/g, '_')}.animation`;
      const extension = java ? 'java' : 'json';
      const content = java
        ? exportJavaAnimations(clips, project.groups, name, project.molangVariables)
        : JSON.stringify(
            exportBedrockAnimations(clips, exportedNames(project), project.name, {
              gecko: project.formatData?.geckoLib ?? project.formatId === 'geckolib_animated_model',
              variables: project.molangVariables
            }),
            null,
            2
          );
      if (window.cubeBricksDesktop?.exportProject) {
        if (
          !(await window.cubeBricksDesktop.exportProject({
            name,
            extension,
            modelContent: content,
            assetType: 'animation'
          }))
        )
          return;
      } else if (androidFiles) {
        if (!(await saveAndroidFile(content, `${name}.${extension}`, java ? 'text/x-java-source' : 'application/json')))
          return;
      } else {
        const url = URL.createObjectURL(
          new Blob([content], { type: java ? 'text/x-java-source' : 'application/json' })
        );
        const link = document.createElement('a');
        link.href = url;
        link.download = `${name}.${extension}`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      toast('ui.animation-exported');
    } catch (error) {
      report(error, 'ui.animation-export-failed');
    }
  }
  const input = $('#animationImportInput');
  $('#animationImport').addEventListener('click', () => input.click());
  input.addEventListener('change', async () => {
    const project = state.project,
      files = [...input.files];
    input.value = '';
    try {
      const documents = [];
      const textures = {};
      for (const file of files) {
        if (file.size > 64 * 1024 * 1024) throw Error('ui.animation-file-too-large');
        if (/\.(png|jpg|jpeg|webp)$/i.test(file.name)) {
          const data = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(file);
          });
          textures[textureResourceKey(file.webkitRelativePath || file.name)] = data;
        } else documents.push(JSON.parse((await file.text()).replace(/^\uFEFF/, '')));
      }
      const effects = {
        ...project.formatData.particleResources?.effects,
        ...collectParticleDocuments(documents).resources.effects
      };
      const referenced = [
        ...new Set(
          Object.values(effects)
            .map((d) => d.particle_effect?.description?.basic_render_parameters?.texture)
            .filter(Boolean)
        )
      ];
      for (const [key, data] of Object.entries(textures))
        if (!key.startsWith('textures/')) {
          const matches = referenced.filter((path) => path.split('/').at(-1) === key);
          if (matches.length === 1) {
            textures[matches[0]] = data;
            delete textures[key];
          }
        }
      if (state.project === project && files.length) importDocuments(documents, textures);
    } catch (error) {
      report(error, 'ui.animation-import-failed');
    }
  });
  $('#animationExport').addEventListener('click', exportAnimations);
  return { importDocument: (data) => importDocuments([data]), exportAnimations };
}
