import { CubeBricksProject, Group, bakeProceduralShape } from '../model.js';
import { ModelFormatId, modelFormatRegistry } from '../common/config/model-formats.js';
import { constrainProject, formatRules } from '../common/core/format-constraints.js';
import { getBlockbenchBoxUv } from '../common/core/geometry-utils.js';
import { reidentifyTextureLayers } from '../common/core/texture-layer-identity.js';
import { materializeFormatCubeRotations } from '../model/format-materialization.js';

export const projectConversionFormats = () =>
  modelFormatRegistry.list().filter((format) => format.status !== 'placeholder');

export function duplicateProjectData(session, name) {
  const data = JSON.parse(session.project.serialize());
  data.projectUuid = crypto.randomUUID();
  data.name = name;
  const textureAssets = structuredClone(session.textureAssets),
    references = new Map();
  for (const asset of textureAssets) {
    const id = crypto.randomUUID();
    for (const old of [asset._uid, asset.uuid, asset.id]) if (old != null) references.set(String(old), id);
    asset._uid = asset.uuid = asset.id = id;
    asset.externalFile = null;
    reidentifyTextureLayers(asset);
  }
  const remap = (value) => {
    if (!value || typeof value !== 'object') return;
    for (const [key, child] of Object.entries(value)) {
      if (key === 'texture' && typeof child === 'string') {
        const next = references.get(child.replace(/^#/, ''));
        if (next) value[key] = child.startsWith('#') ? '#' + next : next;
      } else remap(child);
    }
  };
  remap(data);
  return {
    project: new CubeBricksProject(data),
    textureAssets,
    textureGroups: structuredClone(session.textureGroups || [])
  };
}

export function convertProjectType(source, formatId) {
  const format = projectConversionFormats().find((entry) => entry.id === formatId);
  if (!format) throw Error('ui.project-format-unavailable');
  const project = new CubeBricksProject(JSON.parse(source.serialize()));
  const capabilities = format.capabilities,
    allowed = new Set(capabilities.elements || []);
  const uvRestricted = !capabilities.boxUv || !capabilities.faceUv;
  if (allowed.has('cube') && allowed.has('group')) {
    for (const element of [...project.elements]) {
      if (typeof element.toCubes === 'function' && (!allowed.has(element.type) || uvRestricted))
        bakeProceduralShape(project, element.uid);
    }
  }
  if (!capabilities.boxUv) {
    for (const cube of project.elements.filter((element) => element.type === 'cube' && element.uvMode === 'box')) {
      for (const name of ['north', 'south', 'east', 'west', 'up', 'down']) {
        if (cube.faces[name] === null) continue;
        cube.faces[name] = { ...cube.faces[name], uv: getBlockbenchBoxUv(cube, name) };
      }
      cube.uvMode = 'face';
      cube.autoUv = false;
    }
  }
  project.elements = project.elements.filter(
    (element) => allowed.has(element.type) || (element.type === 'bone' && capabilities.animation)
  );
  if (!allowed.has('group')) project.groups = [];
  project.normalizeHierarchy();
  const defaults = modelFormatRegistry.createDefaults(formatId);
  project.formatId = formatId;
  project.modelType = format.blockbenchFormat || formatId;
  project.formatData = { ...project.formatData, ...defaults.formatData };
  if (formatId !== ModelFormatId.BEDROCK_ENTITY) project.formatData.geckoLib = false;
  if (formatId === ModelFormatId.PARTICLE) project.renderType = defaults.renderType;
  if (!capabilities.animation) {
    project.animations = [];
    project.molangVariables = [];
  }
  if (!capabilities.boxUv) project.uvMode = 'face';
  else if (!capabilities.faceUv) project.uvMode = 'box';
  const rules = formatRules(project);
  if (rules.moddedEntity)
    materializeFormatCubeRotations(
      project,
      project.elements.filter((element) => element.type === 'cube'),
      (data) => new Group(data)
    );
  constrainProject(project);
  project.normalizeHierarchy();
  return project;
}
