import { modelFormatRegistry } from '../config/model-formats.js';

export const BONE_RENDER_MODES = Object.freeze(['above', 'normal', 'below']);
export const BONE_EDIT_OPACITY = 65;
export function supportsBones(project) {
  return modelFormatRegistry.resolve(project?.formatId)?.capabilities.animation === true;
}
export function boneRenderMode(camera) {
  return BONE_RENDER_MODES.includes(camera.boneRenderMode) ? camera.boneRenderMode : 'normal';
}
