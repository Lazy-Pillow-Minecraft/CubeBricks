import { createMolangEditor } from '../../screen/molang-editor/controller.js';
import { curveFunctionSources } from '../curves/curve-function-sources.js';
import {
  functionCurveSource,
  sampleFunctionProgress,
  setFunctionSharing,
  setFunctionSource,
  stationaryCurveAxes,
  functionPeakOffset
} from '../curves/function-curve.js';
import { createAnimationPoseSampler } from '../preview/pose-sampler.js';
import { hitTransitionCurves, transitionPlot } from './easing-curve.js';
import { formatMolang } from '../../common/molang/format.js';
import { molangDiagnosticText } from '../../common/molang/diagnostic-text.js';
import { translateUiKey as t } from '../../common/config/app-config.js';
import { isDrawingCurve, drawingShared, setDrawingShared } from '../curves/drawing-curve.js';
import { createDrawingCurveEditor } from './drawing-curve-editor.js';
import { animationUsesMolang } from '../../common/core/animation-format.js';

export function createCustomCurveEditor({ root, escapeHtml, externalNames, onChange, onEnd, showContextMenu }) {
  const editor = createMolangEditor({
    root,
    escapeHtml,
    locals: ['x'],
    names: () => ['x', ...externalNames()],
    selector: '[data-animation-curve-function]',
    popupId: 'curve-molang-completions'
  });
  const sampler = createAnimationPoseSampler();
  let observedInput = null;
  const resizeObserver = new root.ownerDocument.defaultView.ResizeObserver(() => {
    if (observedInput?.isConnected) editor.refresh(observedInput);
  });
  let context = null,
    axis = 0,
    previousHits = '',
    identity = '',
    validation = null;
  let previewProject = null,
    previewClip = null;
  const drawingEditor = createDrawingCurveEditor({
    root,
    escapeHtml,
    showContextMenu,
    getContext: () => context,
    getAxis: () => axis,
    selectAxis: (value) => {
      axis = value;
      sync(true);
    },
    onChange,
    onEnd
  });

  function validate() {
    const { curve, project, clip, selection, revision, frame } = context;
    if (
      validation?.curve === curve &&
      validation.variables === project.molangVariables &&
      validation.revision === revision
    )
      return validation.issues;
    if (!previewProject || previewProject.uid !== selection.uid)
      previewProject = { uid: selection.uid, groups: [{ uid: selection.uid }] };
    previewProject.molangVariables = project.molangVariables || [];
    if (!previewClip || previewClip.uid !== clip.uid || previewClip.fps !== clip.fps)
      previewClip = { uid: clip.uid, fps: clip.fps, tracks: {}, native: { animation: { blend_weight: '1' } } };
    sampler.sample(previewProject, previewClip, selection.uid, frame, revision);
    const runtime = sampler.runtime;
    runtime.clearDiagnostics();
    const functions = { ...curve, ...curveFunctionSources(curve) };
    const result = sampleFunctionProgress(functions, 0.5, (source, axis, x) => {
      runtime.setQueries({ key_frame_lerp_time: x });
      return runtime.evaluate(source, {
        fallback: NaN,
        location: { clip: clip.uid, bone: selection.uid, channel: selection.channel, axis }
      });
    });
    const issues = runtime.diagnostics.length
      ? runtime.diagnostics.map((issue) => molangDiagnosticText(issue, t))
      : result.issues.map((issue) => t(issue.key));
    validation = { curve, variables: project.molangVariables, revision, issues };
    return issues;
  }

  function sync(forceSource = false) {
    const section = root.querySelector('.animation-custom-function-editor');
    if (!context || !section) return;
    const molang = animationUsesMolang(context.project);
    const drawing = isDrawingCurve(context.curve),
      functions = drawing
        ? { shared: drawingShared(context.curve) }
        : molang
          ? curveFunctionSources(context.curve)
          : { shared: context.curve.shared !== false },
      shared = functions.shared;
    const input = section.querySelector('[data-animation-curve-function]'),
      check = root.querySelector('[data-curve-shared]');
    if (input !== observedInput) {
      if (observedInput) resizeObserver.unobserve(observedInput);
      if (molang) resizeObserver.observe(input);
      observedInput = molang ? input : null;
    }
    check.checked = shared;
    check.disabled = !molang && !drawing;
    root.querySelector('[data-curve-shared-label]').textContent = t(
      drawing || !molang ? 'ui.animation-custom-shared-curve' : 'ui.animation-custom-shared'
    );
    section.querySelector('.animation-custom-equation').hidden = drawing || !molang;
    const offsetInput = root.querySelector('[data-curve-peak-offset]'),
      selection = context.selection;
    const stationary = stationaryCurveAxes(
      context.clip.tracks[selection.uid],
      selection.channel,
      selection.from,
      selection.to
    );
    offsetInput.parentElement.hidden = drawing || !molang || (shared ? !stationary.length : !stationary.includes(axis));
    const peakScope = shared ? 'shared' : 'xyz'[axis];
    if (offsetInput !== root.ownerDocument.activeElement || forceSource || offsetInput.dataset.peakScope !== peakScope)
      offsetInput.value = String(functionPeakOffset({ ...context.curve, shared }, axis));
    offsetInput.dataset.peakScope = peakScope;
    const source = drawing || !molang ? '' : functionCurveSource(functions, axis);
    if (
      !drawing &&
      molang &&
      (forceSource || input !== root.ownerDocument.activeElement) &&
      (forceSource || input.dataset.savedSource !== source)
    ) {
      input.value = context.curve?.generated || !context.curve?.expressions ? formatMolang(source) : source;
      input.scrollTop = input.scrollLeft = 0;
    }
    input.dataset.savedSource = source;
    const label = root.querySelector('[data-curve-axis-label]');
    label.textContent = shared ? '' : 'XYZ'[axis];
    label.className = `animation-custom-axis axis-${'xyz'[axis]}`;
    const graph = root.querySelector('[data-animation-easing-curve]');
    graph.classList.toggle('is-axis-editable', !shared);
    for (const line of graph.querySelectorAll('[data-curve-series]')) {
      line.classList.toggle('is-muted', !shared && line.dataset.curveSeries !== 'xyz'[axis]);
      line.classList.toggle('is-selected', !shared && line.dataset.curveSeries === 'xyz'[axis]);
    }
    const error = section.querySelector('[data-curve-error]'),
      issues = drawing || !molang ? [] : validate();
    error.hidden = !issues.length;
    error.textContent = [...new Set(issues)].join('\n');
    if (!drawing && molang) editor.refresh(input);
    drawingEditor.refresh();
  }

  root.addEventListener('input', (event) => {
    if (isDrawingCurve(context?.curve)) return;
    if (context && event.target.matches('[data-curve-peak-offset]')) {
      const peakOffset = Number(event.target.value);
      if (Number.isFinite(peakOffset)) {
        const functions = curveFunctionSources(context.curve),
          next = { ...context.curve, ...functions, generated: false };
        if (functions.shared) next.peakOffset = peakOffset;
        else {
          next.peakOffsets = [0, 1, 2].map((index) => functionPeakOffset({ ...context.curve, shared: false }, index));
          next.peakOffsets[axis] = peakOffset;
        }
        onChange(next, event.target);
      }
      return;
    }
    if (!context || !event.target.matches('[data-animation-curve-function]') || event.isComposing) return;
    const functions = curveFunctionSources(context.curve);
    const next = setFunctionSource(context.curve, functions, axis, event.target.value);
    previousHits = '';
    onChange(next, event.target);
  });
  root.addEventListener('compositionend', (event) => {
    if (event.target.matches('[data-animation-curve-function]'))
      event.target.dispatchEvent(new Event('input', { bubbles: true }));
  });
  root.addEventListener('change', (event) => {
    if (!context || !event.target.matches('[data-curve-shared]')) return;
    const data = transitionPlot(root.querySelector('[data-animation-easing-curve] svg'));
    const next = isDrawingCurve(context.curve)
      ? setDrawingShared(context.curve, event.target.checked, data?.actualEndpoints || data?.endpoints)
      : setFunctionSharing(context.curve, curveFunctionSources(context.curve), event.target.checked, axis);
    previousHits = '';
    const result = isDrawingCurve(next)
      ? drawingEditor.linkedChange(next, null, true, true)
      : { curve: next, neighbors: [] };
    onChange(result.curve, event.target, result.neighbors);
  });
  root.addEventListener('focusout', (event) => {
    if (event.target.matches('[data-animation-curve-function], [data-curve-shared], [data-curve-peak-offset]')) onEnd();
  });
  root.addEventListener('pointerdown', (event) => {
    const svg = event.target.closest('[data-animation-easing-curve] svg');
    if (
      !svg ||
      !context ||
      isDrawingCurve(context.curve) ||
      event.button !== 0 ||
      curveFunctionSources(context.curve).shared
    )
      return;
    const hits = hitTransitionCurves(svg, event.clientX, event.clientY),
      signature = hits.join(',');
    if (!hits.length) {
      previousHits = '';
      return;
    }
    event.preventDefault();
    axis = signature === previousHits && hits.includes(axis) ? hits[(hits.indexOf(axis) + 1) % hits.length] : hits[0];
    previousHits = signature;
    onEnd();
    sync(true);
  });
  root.addEventListener('pointermove', (event) => {
    const svg = event.target.closest('[data-animation-easing-curve] svg');
    if (svg && !isDrawingCurve(context?.curve))
      svg.style.cursor =
        context && !curveFunctionSources(context.curve).shared && event.target.closest('[data-curve-series]')
          ? 'pointer'
          : '';
  });
  return {
    forgetProject(projectUuid) {
      drawingEditor.forgetProject(projectUuid);
      if (context?.project.projectUuid !== projectUuid) return;
      if (observedInput) resizeObserver.unobserve(observedInput);
      observedInput = context = validation = previewProject = previewClip = null;
      identity = previousHits = '';
      editor.hide();
      sampler.release();
    },
    refresh(next) {
      if (!next) {
        if (observedInput) resizeObserver.unobserve(observedInput);
        // The graph's private sampler otherwise retains the previous variable
        // environment even after the selection (and then the project) closes.
        observedInput = context = validation = previewProject = previewClip = null;
        sampler.release();
        identity = '';
        previousHits = '';
        editor.hide();
        return;
      }
      const key = JSON.stringify([next.clip.uid, next.selection]);
      if (key !== identity) {
        axis = 0;
        previousHits = '';
        identity = key;
        validation = null;
      }
      context = next;
      sync();
    }
  };
}
