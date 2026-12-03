import { keyedChannel, lastAnimationFrame } from '../model.js';
import { findAnimationKey } from '../keys/keyframes.js';
import { animationOutlinerRows } from '../../screen/outliner/animation-tree.js';
import { createAnimationTimeline } from '../timeline/timeline-view.js';
import { expandAnimationKeySelection, matchesAnimationKey, selectedAnimationKeys } from '../timeline/selection.js';
import { createAnimationPropertyEditor } from './property-editor.js';
import { formatMolangDiagnostic } from '../../common/molang/diagnostic-text.js';
import { formatParticleDiagnostic } from '../../particles/diagnostics.js';
import { ConfigKey, configRegistry, resolveUiLanguage, translateUiKey } from '../../common/config/app-config.js';
import { selectedTransition } from '../keys/transitions.js';
import { selectedAnimationTransitions } from '../timeline/transition-selection.js';
import { transitionMarkup } from './transition-editor.js';
import { bindEasingControls } from './easing-controls.js';
import { renderTransitionCurve } from './easing-curve.js';
import { canPreviewExportedMolang } from '../molang/molang-preview.js';
import { createCustomCurveEditor } from './custom-curve-editor.js';
import { animationUsesMolang } from '../../common/core/animation-format.js';

export function createAnimationView({
  state,
  $,
  activeClip,
  escapeHtml,
  expressionDiagnostics = () => [],
  evaluateValue = () => 0,
  externalNames = () => [],
  molangPreviewClip = () => null,
  onCustomCurveChange = () => {},
  onCustomCurveEnd = () => {},
  showContextMenu
}) {
  let lastProject,
    lastStructure = '',
    lastProperties = '',
    lastPropertyLayout = '',
    lastHighlight = '';
  let lastSettings = '',
    lastList = '',
    lastPropertyFrame = null;
  const lastIssues = new WeakMap();
  let warningRows = [];
  const timeline = createAnimationTimeline({ state, $, escapeHtml });
  const propertyEditor = createAnimationPropertyEditor({
    root: $('#animationFrameProperties'),
    activeClip,
    escapeHtml,
    evaluateValue,
    externalNames,
    expressionsEnabled: () => animationUsesMolang(state.project)
  });
  bindEasingControls($('#animationFrameProperties'));
  const curveEditor = createCustomCurveEditor({
    root: $('#animationFrameProperties'),
    escapeHtml,
    externalNames,
    onChange: onCustomCurveChange,
    onEnd: onCustomCurveEnd,
    showContextMenu
  });
  function refreshWarnings() {
    if (state.mode !== 'animate' || !animationUsesMolang(state.project)) return;
    const language = resolveUiLanguage(configRegistry.get(ConfigKey.LANGUAGE));
    const translateDiagnostic = (key, values) => translateUiKey(key, language, values);
    for (const { animation, warning } of warningRows) {
      const issues = expressionDiagnostics(animation);
      const previous = lastIssues.get(warning);
      if (issues !== previous?.issues || language !== previous?.language) {
        lastIssues.set(warning, { issues, language });
        warning.hidden = !issues.length;
        const title = issues
          .map((issue) =>
            issue.code === 'particle'
              ? formatParticleDiagnostic(issue, translateDiagnostic)
              : formatMolangDiagnostic(issue, translateDiagnostic)
          )
          .join('\n\n');
        if (warning.title !== title) warning.title = title;
      }
    }
  }
  configRegistry.subscribe(ConfigKey.LANGUAGE, () => queueMicrotask(refreshWarnings));
  function refresh(revision = 0, structureRevision = revision) {
    if (state.mode !== 'animate') return;
    const molang = animationUsesMolang(state.project),
      clip = activeClip(),
      keys = selectedAnimationKeys(state, clip);
    const segment = selectedTransition(state, clip);
    const propertyKeys = clip && keys.length === 1 ? expandAnimationKeySelection(keys, clip) : [];
    const propertyKeyframe = propertyKeys.length === 1 ? propertyKeys[0] : null;
    const multipleProperties =
      keys.length > 1 || propertyKeys.length > 1 || selectedAnimationTransitions(state, clip).length > 1;
    const selected = keys.length
      ? [...new Set(keys.map((key) => key.uid))]
      : [...state.selectedUids].filter((uid) => state.project.getNode(uid)?.type === 'group');
    const keySelection = keys.map((key) => `${key.uid}:${key.frame}:${key.channel || 'all'}`).join(',');
    if (lastProject !== state.project) {
      lastProject = state.project;
      lastStructure = lastProperties = lastPropertyLayout = lastSettings = lastList = '';
      propertyEditor.reset();
    }
    const structure = `${clip?.uid}:${structureRevision}:${state.project.hierarchyRevision}:${state.project.formatId}`;
    if (structure !== lastStructure) {
      lastStructure = structure;
      lastHighlight = '';
      const listKey = `${molang}:${clip?.uid}:${state.project.animations.map((animation) => `${animation.uid}:${animation.name}:${animation.loop || 'loop'}`).join('|')}`;
      if (listKey !== lastList) {
        lastList = listKey;
        $('#animationList').innerHTML = state.project.animations
          .map(
            (animation) =>
              `<div class="animation-list-row${animation === clip ? ' active' : ''}" data-animation-row="${animation.uid}"><button type="button" data-animation-select="${animation.uid}"><span class="animation-list-name">${escapeHtml(animation.name)}</span>${molang ? '<span class="animation-molang-warning" role="img" aria-label="ui.animation-molang-warning" hidden><img src="assets/ui-icons/warning.svg" alt="" /></span>' : ''}</button><button type="button" data-animation-loop="${animation.uid}" data-loop-mode="${animation.loop || 'loop'}" title="ui.animation-loop-${animation.loop || 'loop'}" aria-label="ui.animation-loop-${animation.loop || 'loop'}"><span aria-hidden="true"></span></button></div>`
          )
          .join('');
      }
      const animationsByUid = new Map(state.project.animations.map((animation) => [animation.uid, animation]));
      warningRows = [...$('#animationList').querySelectorAll('[data-animation-row]')]
        .map((row) => ({
          animation: animationsByUid.get(row.dataset.animationRow),
          warning: row.querySelector('.animation-molang-warning')
        }))
        .filter((row) => row.warning);
      const settingsKey = `${clip?.uid}:${clip?.name}:${clip?.fps}:${clip?.length}:${clip?.loop}`;
      if (settingsKey !== lastSettings) {
        lastSettings = settingsKey;
        $('#animationSettings').innerHTML = clip
          ? `<label><span>ui.animation-name</span><input data-animation-info="name" value="${escapeHtml(clip.name)}" /></label><label><span>ui.animation-fps</span><input type="number" min="1" max="120" step="1" data-animation-info="fps" value="${clip.fps}" /></label><label><span>ui.animation-length</span><input type="number" min="${lastAnimationFrame(clip)}" step="any" data-animation-info="length" value="${clip.length}" /></label>`
          : '<p class="animation-empty">ui.animation-empty</p>';
      }
      const groups = animationOutlinerRows(state.project, new Set(), '', 32, 0).filter((row) => row.node);
      timeline.render(clip, groups);
      const endInput = $('#animationSettings [data-animation-info="length"]');
      if (endInput) {
        const minimum = String(lastAnimationFrame(clip));
        if (endInput.min !== minimum) endInput.min = minimum;
      }
    }
    const frame = propertyKeyframe?.frame ?? state.timelineFrame;
    const segmentKey = segment ? JSON.stringify(segment) : '';
    const molangAvailable = canPreviewExportedMolang(state.project),
      molangPreview = molangAvailable && Boolean(state.project.formatData.animationMolangPreview);
    const propertyKey = `${structure}:${revision}:${keySelection}:${selected.join(',')}:${segmentKey}:${molangPreview}`;
    const segmentType =
      segment &&
      clip.tracks[segment.uid].transitions?.[segment.channel]?.find(
        (item) => item.from === segment.from && item.to === segment.to
      )?.type;
    const propertySplit =
      propertyKeyframe &&
      Boolean(findAnimationKey(clip.tracks[propertyKeyframe.uid]?.[propertyKeyframe.channel], frame)?.pre);
    const propertyLayout = `${clip?.uid}:${multipleProperties}:${propertyKeyframe?.uid}:${propertyKeyframe?.channel}:${propertySplit}:${propertyKeyframe ? state.project.getNode(propertyKeyframe.uid).name : ''}:${segmentKey}:${segmentType}:${molangAvailable}:${molangPreview}`;
    const properties = propertyEditor.fields;
    if (propertyKey !== lastProperties || propertyLayout !== lastPropertyLayout) {
      lastProperties = propertyKey;
      if (propertyLayout !== lastPropertyLayout) {
        lastPropertyLayout = propertyLayout;
        properties.innerHTML = segment
          ? transitionMarkup(clip, segment, state.project.getNode(segment.uid), escapeHtml, {
              molangAvailable,
              molangPreview
            })
          : multipleProperties
            ? ''
            : !clip
              ? '<p class="animation-empty">ui.animation-empty</p>'
              : !propertyKeyframe
                ? '<p class="animation-empty">ui.animation-select-key</p>'
                : propertyEditor.groupMarkup(
                    state.project.getNode(propertyKeyframe.uid),
                    propertyKeyframe.channel,
                    findAnimationKey(clip.tracks[propertyKeyframe.uid]?.[propertyKeyframe.channel], frame)
                  );
      }
      for (const input of properties.querySelectorAll('[data-animation-channel]')) {
        if (input === document.activeElement) continue;
        const value =
          propertyKeyframe?.channel === input.dataset.animationChannel
            ? keyedChannel(
                clip,
                input.dataset.groupUid,
                input.dataset.animationChannel,
                frame,
                input.dataset.animationSide
              )?.[Number(input.dataset.axis)]
            : undefined;
        propertyEditor.syncField(input, value);
      }
      const argumentInput = properties.querySelector('[data-animation-easing-arg]');
      if (argumentInput && argumentInput !== document.activeElement && segment) {
        const value = clip.tracks[segment.uid].transitions[segment.channel].find(
          (item) => item.from === segment.from && item.to === segment.to
        )?.args?.[0];
        if (value !== undefined) argumentInput.value = String(value);
      }
      if (segment)
        renderTransitionCurve(properties, clip, segment, state.project, {
          molangClip: molangPreview ? molangPreviewClip() : null
        });
      const custom =
        segmentType === 'custom' &&
        clip.tracks[segment.uid].transitions[segment.channel].find(
          (item) => item.from === segment.from && item.to === segment.to
        );
      curveEditor.refresh(
        custom
          ? {
              curve: custom.curve,
              clip,
              selection: segment,
              project: state.project,
              revision,
              frame: state.timelineFrame
            }
          : null
      );
    }
    if (lastPropertyFrame !== frame || propertyKey !== properties.dataset.propertyKey) {
      lastPropertyFrame = frame;
      properties.dataset.propertyKey = propertyKey;
      for (const input of properties.querySelectorAll('[data-animation-channel]'))
        input.dataset.animationFrame = String(frame);
    }
    const differenceToggle = properties.querySelector('[data-animation-difference]');
    if (differenceToggle) differenceToggle.dataset.animationFrame = String(frame);
    propertyEditor.refreshDetail({
      clipUid: clip?.uid,
      selected,
      multiple: !propertyKeyframe,
      frame,
      channel: propertyKeyframe?.channel || null,
      split: propertySplit
    });
    timeline.refreshExpressions(clip, revision);
    timeline.refresh();
    refreshWarnings();
    const unbound = $('#animationSettings .animation-unbound');
    if (clip?.native?.unboundNames?.length && !unbound) {
      const note = document.createElement('p');
      note.className = 'animation-empty animation-unbound';
      note.textContent = 'ui.animation-unbound-bones';
      note.title = clip.native.unboundNames.join(', ');
      $('#animationSettings').append(note);
    }
    const frameText = `${Math.floor(state.timelineFrame)} / ${clip?.length ?? 0}`,
      playing = String(state.timelinePlaying);
    if ($('#animationFrameLabel').textContent !== frameText) $('#animationFrameLabel').textContent = frameText;
    if ($('#animationPlay').dataset.playing !== playing) {
      $('#animationPlay').dataset.playing = playing;
      $('#animationPlay').setAttribute('aria-pressed', playing);
    }
    $('#animationExport').disabled = !state.project.animations.length;
    for (const button of document.querySelectorAll('[data-animation-transport]'))
      button.disabled = !clip && !(button.id === 'animationPlay' && state.timelinePlaying);
    const highlight = `${keySelection}:${[...state.selectedUids].join(',')}`;
    if (highlight !== lastHighlight) {
      lastHighlight = highlight;
      for (const label of $('#animationTimeline').querySelectorAll('[data-animation-bone]'))
        label.classList.toggle('active', state.selectedUids.has(label.dataset.animationBone));
      for (const key of $('#animationTimeline').querySelectorAll('[data-animation-key]'))
        key.classList.toggle(
          'active',
          keys.some((selected) =>
            matchesAnimationKey(
              selected,
              key.dataset.groupUid,
              Number(key.dataset.animationKey),
              key.dataset.animationChannel || null
            )
          )
        );
    }
  }
  function forgetProject(projectUuid) {
    curveEditor.forgetProject(projectUuid);
    if (lastProject?.projectUuid !== projectUuid) return;
    lastProject = null;
    warningRows = [];
    propertyEditor.reset();
    propertyEditor.fields.replaceChildren();
    $('#animationList').replaceChildren();
    timeline.reset();
  }
  return { refresh, timeline, forgetProject };
}
