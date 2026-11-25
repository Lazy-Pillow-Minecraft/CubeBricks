import { keyedChannel, lastAnimationFrame } from './model.js';
import { animationOutlinerRows } from '../screen/outliner/animation-tree.js';
import { createAnimationTimeline } from './timeline-view.js';
import { selectedAnimationKeys } from './selection.js';
import { createAnimationPropertyEditor } from './property-editor.js';
import { formatMolangDiagnostic } from '../common/molang/diagnostic-text.js';
import { ConfigKey, configRegistry, resolveUiLanguage, translateUiKey } from '../common/config/app-config.js';

export function createAnimationView({ state, $, activeClip, escapeHtml, expressionDiagnostics = () => [], evaluateValue = () => 0, externalNames = () => [] }) {
  let lastProject, lastStructure = '', lastProperties = '', lastPropertyLayout = '', lastHighlight = '';
  let lastSettings = '', lastList = '', lastPropertyFrame = null;
  const lastIssues = new WeakMap();
  let warningRows = [];
  const timeline = createAnimationTimeline({ state, $, escapeHtml });
  const propertyEditor = createAnimationPropertyEditor({ root: $('#animationFrameProperties'), activeClip, escapeHtml, evaluateValue, externalNames });
  function refreshWarnings() {
    if (state.mode !== 'animate') return;
    const language = resolveUiLanguage(configRegistry.get(ConfigKey.LANGUAGE));
    const translateDiagnostic = (key, values) => translateUiKey(key, language, values);
    for (const { animation, warning } of warningRows) {
      const issues = expressionDiagnostics(animation);
      const previous = lastIssues.get(warning);
      if (issues !== previous?.issues || language !== previous?.language) {
        lastIssues.set(warning, { issues, language });
        warning.hidden = !issues.length;
        const title = issues.map(issue => formatMolangDiagnostic(issue, translateDiagnostic)).join('\n\n');
        if (warning.title !== title) warning.title = title;
      }
    }
  }
  configRegistry.subscribe(ConfigKey.LANGUAGE, () => queueMicrotask(refreshWarnings));
  function refresh(revision = 0, structureRevision = revision) {
    if (state.mode !== 'animate') return;
    const clip = activeClip(), keys = selectedAnimationKeys(state, clip);
    const selected = keys.length ? [...new Set(keys.map(key => key.uid))]
      : [...state.selectedUids].filter(uid => state.project.getNode(uid)?.type === 'group');
    const keySelection = keys.map(key => `${key.uid}:${key.frame}`).join(',');
    if (lastProject !== state.project) {
      lastProject = state.project; lastStructure = lastProperties = lastPropertyLayout = lastSettings = lastList = '';
      propertyEditor.reset();
    }
    const structure = `${clip?.uid}:${structureRevision}:${state.project.hierarchyRevision}`;
    if (structure !== lastStructure) {
      lastStructure = structure;
      lastHighlight = '';
      const listKey = `${clip?.uid}:${state.project.animations.map(animation => `${animation.uid}:${animation.name}`).join('|')}`;
      if (listKey !== lastList) {
        lastList = listKey;
        $('#animationList').innerHTML = state.project.animations.map(animation => `<div class="animation-list-row${animation === clip ? ' active' : ''}" data-animation-row="${animation.uid}"><button type="button" data-animation-select="${animation.uid}"><span class="animation-list-name">${escapeHtml(animation.name)}</span><span class="animation-molang-warning" role="img" aria-label="ui.animation-molang-warning" hidden><img src="assets/ui-icons/warning.svg" alt="" /></span></button><button type="button" data-animation-remove="${animation.uid}" title="ui.animation-delete">×</button></div>`).join('');
      }
      const animationsByUid = new Map(state.project.animations.map(animation => [animation.uid, animation]));
      warningRows = [...$('#animationList').querySelectorAll('[data-animation-row]')].map(row => ({
        animation: animationsByUid.get(row.dataset.animationRow), warning: row.querySelector('.animation-molang-warning')
      }));
      const settingsKey = `${clip?.uid}:${clip?.name}:${clip?.fps}:${clip?.length}:${clip?.loop}`;
      if (settingsKey !== lastSettings) {
        lastSettings = settingsKey;
        $('#animationSettings').innerHTML = clip ? `<label><span>ui.animation-name</span><input data-animation-info="name" value="${escapeHtml(clip.name)}" /></label><label><span>ui.animation-fps</span><input type="number" min="1" max="120" step="1" data-animation-info="fps" value="${clip.fps}" /></label><label><span>ui.animation-length</span><input type="number" min="${lastAnimationFrame(clip)}" step="any" data-animation-info="length" value="${clip.length}" /></label><label><span>ui.animation-loop-mode</span><select data-animation-info="loop">${['once', 'hold', 'loop'].map(mode => `<option value="${mode}"${(clip.loop || 'loop') === mode ? ' selected' : ''}>ui.animation-loop-${mode}</option>`).join('')}</select></label>` : '<p class="animation-empty">ui.animation-empty</p>';
      }
      const groups = animationOutlinerRows(state.project, new Set(), '', 32, 0).filter(row => row.node);
      timeline.render(clip, groups);
      const endInput = $('#animationSettings [data-animation-info="length"]');
      if (endInput) {
        const minimum = String(lastAnimationFrame(clip));
        if (endInput.min !== minimum) endInput.min = minimum;
      }
    }
    const frame = keys.length === 1 ? keys[0].frame : state.timelineFrame;
    const propertyKey = `${structure}:${revision}:${keySelection}:${selected.join(',')}`;
    const propertyLayout = `${clip?.uid}:${keys.length > 1}:${selected.map(uid => `${uid}:${state.project.getNode(uid).name}`).join(',')}`;
    const properties = propertyEditor.fields;
    if (propertyKey !== lastProperties || propertyLayout !== lastPropertyLayout) {
      lastProperties = propertyKey;
      if (propertyLayout !== lastPropertyLayout && !properties.contains(document.activeElement)) {
        lastPropertyLayout = propertyLayout;
        properties.innerHTML = keys.length > 1 ? '' : !clip ? '<p class="animation-empty">ui.animation-empty</p>' : !selected.length ? '<p class="animation-empty">ui.animation-select-group</p>' : selected.map(uid => propertyEditor.groupMarkup(state.project.getNode(uid))).join('');
      }
      for (const input of properties.querySelectorAll('[data-animation-channel]')) {
        if (input === document.activeElement) continue;
        const value = keys.length === 1 ? keyedChannel(clip, input.dataset.groupUid, input.dataset.animationChannel, frame)?.[Number(input.dataset.axis)] : undefined;
        propertyEditor.syncField(input, value);
      }
    }
    if (lastPropertyFrame !== frame || propertyKey !== properties.dataset.propertyKey) {
      lastPropertyFrame = frame; properties.dataset.propertyKey = propertyKey;
      for (const input of properties.querySelectorAll('[data-animation-channel]')) input.dataset.animationFrame = String(frame);
    }
    propertyEditor.refreshDetail({ clipUid: clip?.uid, selected, multiple: keys.length > 1, frame });
    timeline.refresh();
    refreshWarnings();
    const unbound = $('#animationSettings .animation-unbound');
    if (clip?.native?.unboundNames?.length && !unbound) {
      const note = document.createElement('p'); note.className = 'animation-empty animation-unbound';
      note.textContent = 'ui.animation-unbound-bones'; note.title = clip.native.unboundNames.join(', ');
      $('#animationSettings').append(note);
    }
    const frameText = String(Math.floor(state.timelineFrame)), playing = String(state.timelinePlaying);
    if ($('#animationFrameLabel').textContent !== frameText) $('#animationFrameLabel').textContent = frameText;
    if ($('#animationPlay').dataset.playing !== playing) {
      $('#animationPlay').dataset.playing = playing;
      $('#animationPlay').setAttribute('aria-pressed', playing);
    }
    $('#animationExport').disabled = !state.project.animations.length;
    for (const button of document.querySelectorAll('[data-animation-transport]')) button.disabled = !clip;
    const highlight = `${keySelection}:${[...state.selectedUids].join(',')}`;
    if (highlight !== lastHighlight) {
      lastHighlight = highlight;
      for (const label of $('#animationTimeline').querySelectorAll('[data-animation-bone]')) label.classList.toggle('active', state.selectedUids.has(label.dataset.animationBone));
      for (const key of $('#animationTimeline').querySelectorAll('[data-animation-key]')) key.classList.toggle('active', keys.some(selected => selected.uid === key.dataset.groupUid && selected.frame === Number(key.dataset.animationKey)));
    }
  }
  return { refresh, timeline };
}
