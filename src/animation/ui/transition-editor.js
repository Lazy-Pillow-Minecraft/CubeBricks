import { easingArgument, EASING_FAMILIES } from '../curves/easing.js';
import { channelTransitions } from '../keys/transitions.js';
import { EASING_BUTTON_FAMILIES, EASING_MODES, easingFamily, easingMode, easingIconStyle } from './easing-icons.js';

export function transitionMarkup(
  clip,
  selection,
  group,
  escapeHtml,
  { molangAvailable = false, molangPreview = false } = {}
) {
  const segment = channelTransitions(clip.tracks[selection.uid], selection.channel).find(
    (item) => item.from === selection.from && item.to === selection.to
  );
  if (!segment) return '';
  const parameter = easingArgument(segment.type),
    argument = segment.args?.[0] ?? parameter?.value;
  const family = easingFamily(segment.type),
    mode = easingMode(segment.type);
  const curveModes = ['function', 'bezier', 'curve'];
  const attribute = (value) => escapeHtml(String(value)).replaceAll('"', '&quot;');
  const iconButton = (value, kind, title, selected) =>
    `<button type="button" data-easing-${kind}="${value}" title="${title}" aria-label="${title}" aria-pressed="${selected}" style="${attribute(easingIconStyle(value))}"><span class="animation-easing-icon" aria-hidden="true"></span></button>`;
  return `<section class="animation-transition-properties"><div class="animation-transition-heading"><div class="animation-transition-summary"><strong>${escapeHtml(group.name)}</strong>
    <span>ui.animation-${selection.channel}</span><span translate="no">${segment.from} → ${segment.to}</span></div>
    ${molangAvailable ? `<button type="button" class="animation-molang-preview" data-animation-molang-preview aria-pressed="${molangPreview}" title="ui.animation-molang-preview" aria-label="ui.animation-molang-preview"><span aria-hidden="true"></span></button>` : ''}</div>
    <input type="hidden" data-animation-easing value="${attribute(segment.type)}" />
    <div class="animation-easing-row"><span>ui.animation-transition</span><div class="animation-easing-options" role="group" aria-label="ui.animation-transition">${EASING_BUTTON_FAMILIES.map((value) => iconButton(value, 'family', `ui.animation-easing-${EASING_FAMILIES.includes(value) ? `family-${value}` : value}`, family === value)).join('')}</div></div>
    ${EASING_FAMILIES.includes(family) ? `<div class="animation-easing-row"><span>ui.animation-easing-type</span><div class="animation-easing-options" role="group" aria-label="ui.animation-easing-type">${EASING_MODES.map((value) => iconButton(value, 'mode', `ui.animation-easing-mode-${value}`, mode === value)).join('')}</div></div>` : ''}
    ${parameter ? `<label><span>ui.animation-easing-${parameter.label}</span><input data-animation-easing-arg type="${typeof argument === 'string' ? 'text' : 'number'}" step="${parameter.step}"${parameter.min !== undefined ? ` min="${parameter.min}"` : ''} value="${attribute(argument)}" /></label>` : ''}
    ${segment.type === 'custom' ? `<div class="animation-custom-modes" style="--curve-mode-count:${curveModes.length}" role="tablist" aria-label="ui.animation-custom-mode"><span class="animation-custom-mode-highlight" aria-hidden="true"></span>${curveModes.map((value) => `<button type="button" role="tab" data-curve-mode="${value}" aria-selected="${(segment.curve?.editorMode || 'function') === value}">ui.animation-custom-mode-${value}</button>`).join('')}</div>` : ''}
    ${segment.type === 'custom' ? `<div class="animation-custom-function-options"><label><input type="checkbox" data-curve-shared /><span data-curve-shared-label>ui.animation-custom-shared</span></label><label class="animation-custom-peak-offset" hidden><span>ui.animation-custom-peak-offset</span><input type="number" step=".1" data-curve-peak-offset value="0" aria-label="ui.animation-custom-peak-offset" title="ui.animation-custom-peak-offset-tip" /></label><span class="animation-custom-axis" data-curve-axis-label translate="no"></span></div>` : ''}
    <div class="animation-curve-panel"><div class="animation-easing-curve" data-animation-easing-curve role="img" aria-label="ui.animation-easing-curve"><svg viewBox="0 0 400 200" aria-hidden="true"></svg></div>
      ${
        segment.type === 'custom'
          ? `<div class="animation-fourier-options" data-fourier-options hidden><div class="animation-fourier-divider" aria-hidden="true"></div><div class="animation-fourier-fields">${[
              ['order', 1, 64, 1],
              ['tolerance', 0, 1000000, 0.001],
              ['samples', 64, 4096, 64],
              ['smoothing', 0, 1, 0.001]
            ]
              .map(
                ([name, min, max, step]) =>
                  `<label><span>ui.animation-fourier-${name}</span><input type="number" data-fourier-setting="${name}" min="${min}" max="${max}" step="${step}" aria-label="ui.animation-fourier-${name}" /></label>`
              )
              .join(
                ''
              )}</div><div class="animation-fourier-result"><span>ui.animation-fourier-terms</span><output data-fourier-terms translate="no"></output><span>ui.animation-fourier-error</span><output data-fourier-error translate="no" title="ui.animation-fourier-error-tip"></output></div></div>`
          : ''
      }</div>
    ${
      segment.type === 'custom'
        ? `<section class="animation-custom-function-editor"><div class="animation-drawing-source" data-drawing-source hidden><div class="molang-editor" data-drawing-source-editor><pre data-molang-mirror aria-hidden="true" translate="no"></pre><input type="text" data-drawing-molang data-molang-field readonly spellcheck="false" aria-label="ui.animation-fourier-source" /></div><button type="button" data-drawing-source-toggle aria-expanded="false" title="ui.animation-fourier-source-expand" aria-label="ui.animation-fourier-source-expand"><span aria-hidden="true"></span></button></div>
      <div class="animation-custom-equation"><div class="molang-editor"><span class="animation-custom-equation-prefix" translate="no" aria-hidden="true">y =</span><pre data-molang-mirror aria-hidden="true" translate="no"></pre><textarea data-animation-curve-function data-molang-field data-molang-multiline data-molang-autosize spellcheck="false" autocomplete="off" autocapitalize="off" rows="1" aria-label="ui.animation-custom-function"></textarea></div></div>
      <p class="animation-custom-function-error" data-curve-error role="status" hidden></p></section>`
        : ''
    }</section>`;
}
