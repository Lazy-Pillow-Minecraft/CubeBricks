import { modelFormatRegistry } from '../config/model-formats.js';

export const animationUsesMolang = (project) =>
  modelFormatRegistry.resolve(project?.formatId)?.capabilities.animationMolang !== false;
export const animationHasVariables = (project) =>
  modelFormatRegistry.resolve(project?.formatId)?.capabilities.animationVariables !== false;
const native = Object.freeze({ nativeCurves: true });
const molangModes = Object.freeze(['function', 'bezier', 'curve']);
const nativeModes = Object.freeze(['bezier', 'curve']);
// Expression support and curve evaluation are independent: Java can evaluate
// Molang keys while retaining exact drawing curves instead of Fourier fits.
export const animationCurveOptions = (project) =>
  modelFormatRegistry.resolve(project?.formatId)?.capabilities.animationNativeCurves ? native : undefined;
export const animationCurveModes = (project) => (animationUsesMolang(project) ? molangModes : nativeModes);
