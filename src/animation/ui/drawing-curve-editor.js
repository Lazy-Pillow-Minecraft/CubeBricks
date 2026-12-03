import {
  isDrawingCurve,
  setDrawingMode,
  drawingProfile,
  drawingDefinition,
  drawingShared,
  setDrawingDefinition,
  setDrawingSettings,
  drawingFit,
  resetDrawing
} from '../curves/drawing-curve.js';
import { fourierSettings } from '../curves/fourier-fit.js';
import {
  transitionPlot,
  transitionCurveData,
  curvePlotPoint,
  curvePlotValue,
  curvePlotCoordinates,
  curveBaseline,
  hitTransitionCurves,
  renderTransitionCurve
} from './easing-curve.js';
import {
  adjacentBezier,
  numericBezierEndpoints,
  drawingBezierVector,
  editBezierJoint
} from '../curves/bezier-joints.js';
import { translateUiKey as t } from '../../common/config/app-config.js';
import { snapBezierHandle } from '../curves/bezier-handle-snap.js';
import { drawingCurveSource } from '../curves/drawing-curve-source.js';
import { createMolangEditor } from '../../screen/molang-editor/controller.js';
import { formatMolang } from '../../common/molang/format.js';
import { animationCurveOptions, animationCurveModes } from '../../common/core/animation-format.js';

export function createDrawingCurveEditor({
  root,
  escapeHtml,
  getContext,
  getAxis,
  selectAxis,
  onChange,
  onEnd,
  showContextMenu = () => {}
}) {
  const win = root.ownerDocument.defaultView;
  let drag = null,
    pendingPoint = null,
    previousHits = '';
  const expandedSources = new Set();
  const sourceEditor = createMolangEditor({
    root,
    escapeHtml,
    selector: '[data-drawing-molang]',
    popupId: 'drawing-molang-readonly'
  });
  const sourceKey = (context) => JSON.stringify([context.project.projectUuid, context.clip.uid, context.selection]);
  function refreshSource() {
    const context = getContext(),
      wrapper = root.querySelector('[data-drawing-source]');
    if (!wrapper) return;
    const active = isDrawingCurve(context?.curve) && !animationCurveOptions(context.project)?.nativeCurves;
    wrapper.hidden = !active;
    if (!active) return;
    const expanded = expandedSources.has(sourceKey(context)),
      host = wrapper.querySelector('[data-drawing-source-editor]');
    const tag = expanded ? 'TEXTAREA' : 'INPUT';
    let input = host.querySelector('[data-drawing-molang]');
    if (input.tagName !== tag) {
      input.remove();
      input = root.ownerDocument.createElement(tag.toLowerCase());
      if (!expanded) input.type = 'text';
      input.readOnly = true;
      input.spellcheck = false;
      input.dataset.drawingMolang = '';
      input.dataset.molangField = '';
      input.setAttribute('aria-label', t('ui.animation-fourier-source'));
      if (expanded) {
        input.rows = 1;
        input.wrap = 'soft';
        input.dataset.molangMultiline = '';
        input.dataset.molangAutosize = '';
      }
      host.append(input);
    }
    wrapper.classList.toggle('is-expanded', expanded);
    const source = drawingCurveSource(
      context.curve,
      context.clip.tracks[context.selection.uid],
      context.selection,
      getAxis()
    );
    const value = expanded ? formatMolang(source) : source;
    if (input.value !== value) {
      input.value = value;
      input.scrollLeft = input.scrollTop = 0;
    }
    const button = wrapper.querySelector('[data-drawing-source-toggle]');
    button.setAttribute('aria-expanded', String(expanded));
    button.title = t(expanded ? 'ui.animation-fourier-source-collapse' : 'ui.animation-fourier-source-expand');
    button.setAttribute('aria-label', button.title);
    sourceEditor.refresh(input);
  }
  const graph = () => root.querySelector('[data-animation-easing-curve]');
  const svg = () => graph()?.querySelector('svg');
  const valid = (gesture = drag) =>
    gesture &&
    getContext()?.project === gesture.context.project &&
    getContext()?.clip === gesture.context.clip &&
    JSON.stringify(getContext()?.selection) === gesture.selection;
  function releasePointer(pointerId) {
    try {
      if (root.hasPointerCapture(pointerId)) root.releasePointerCapture(pointerId);
    } catch {
      /* Detached capture. */
    }
  }
  function cancelPendingPoint() {
    if (!pendingPoint) return;
    const gesture = pendingPoint;
    pendingPoint = null;
    releasePointer(gesture.pointerId);
  }
  function endpoints(segment) {
    const context = getContext(),
      { selection, clip } = context,
      track = clip.tracks[selection.uid];
    const numeric = numericBezierEndpoints(track, selection.channel, segment);
    if (numeric) return numeric;
    const data =
      segment.from === selection.from && segment.to === selection.to
        ? transitionPlot(svg())
        : transitionCurveData(clip, { ...selection, from: segment.from, to: segment.to }, context.project);
    return data?.actualEndpoints || data?.endpoints;
  }
  function linkedChange(curve, side = null, synchronize = false, allAxes = false) {
    const original = getContext(),
      neighbors = new Map();
    if (curve.editorMode !== 'bezier') return { curve, neighbors: [] };
    const { uid, channel } = original.selection,
      source = original.clip.tracks[uid];
    const segments = source.transitions[channel].map((segment) => ({ ...segment }));
    const context = {
      ...original,
      clip: {
        ...original.clip,
        tracks: {
          ...original.clip.tracks,
          [uid]: { ...source, transitions: { ...source.transitions, [channel]: segments } }
        }
      }
    };
    const own = segments.find(
      (segment) => segment.from === original.selection.from && segment.to === original.selection.to
    );
    own.curve = curve;
    for (const endpoint of side === null ? [0, 1] : [side]) {
      for (const axis of allAxes && !drawingShared(curve) ? [0, 1, 2] : [getAxis()]) {
        const result = editBezierJoint(context, curve, axis, endpoint, { synchronize, endpoints });
        own.curve = curve = result.curve;
        for (const item of result.neighbors) {
          segments.find((segment) => segment.from === item.from && segment.to === item.to).curve = item.curve;
          neighbors.set(`${item.from}:${item.to}`, item);
        }
      }
    }
    return { curve, neighbors: [...neighbors.values()] };
  }
  function toggleJoint(side) {
    const context = getContext();
    if (!context || context.curve.editorMode !== 'bezier') return;
    onEnd();
    const result = editBezierJoint(context, context.curve, getAxis(), side, { toggle: true, endpoints });
    onChange(result.curve, root, result.neighbors);
    onEnd();
  }
  function jointsMarkup(data, definition, axis) {
    const context = getContext(),
      { selection, clip } = context,
      track = clip.tracks[selection.uid];
    return [0, 1]
      .map((side) => {
        const neighbor = adjacentBezier(track, selection.channel, selection.from, selection.to, side);
        if (!neighbor) return '';
        const ownValues = endpoints(selection),
          otherValues = endpoints(neighbor),
          linked = Boolean(definition.links?.[side]);
        const anchor = curvePlotCoordinates(data, side, data.endpoints[side][axis]);
        const handle = definition.handles[side];
        const handlePoint = curvePlotCoordinates(data, handle[0], curveBaseline(data, axis, handle[0]) + handle[1]);
        const dx = handlePoint[0] - anchor[0],
          dy = handlePoint[1] - anchor[1],
          length = Math.hypot(dx, dy) || 1;
        const normal = [(-dy / length) * 10, (dx / length) * 10];
        const tick = linked
          ? `<path class="animation-bezier-joint-tick" d="M${anchor[0] - normal[0]} ${anchor[1] - normal[1]}L${anchor[0] + normal[0]} ${anchor[1] + normal[1]}" />`
          : '';
        let ray = '';
        if (linked && ownValues && otherValues) {
          const vector = drawingBezierVector(neighbor.curve, 1 - side, otherValues, axis, neighbor, data.shared);
          const point = curvePlotCoordinates(
            data,
            side + vector[0] / (selection.to - selection.from),
            data.endpoints[side][axis] + vector[1]
          );
          const norm = Math.hypot(point[0] - anchor[0], point[1] - anchor[1]);
          if (norm)
            ray = `<path class="animation-bezier-opposite-ray" d="M${anchor.join(' ')}L${anchor[0] + ((point[0] - anchor[0]) / norm) * 10000} ${anchor[1] + ((point[1] - anchor[1]) / norm) * 10000}" />`;
        }
        return `${ray}<g class="animation-bezier-joint${linked ? ' is-linked' : ''}" data-bezier-joint="${side}" tabindex="0" role="button" aria-pressed="${linked}"><title>${t('ui.animation-bezier-joint-symmetry')}</title>${tick}<circle class="control-hit" cx="${anchor[0]}" cy="${anchor[1]}" r="9" /><circle class="joint-marker" cx="${anchor[0]}" cy="${anchor[1]}" r="4" /></g>`;
      })
      .join('');
  }
  function controlMarkup(data, definition, axis, mode) {
    const a = data.endpoints[0][axis],
      b = data.endpoints[1][axis];
    const at = (point) => curvePlotCoordinates(data, point[0], curveBaseline(data, axis, point[0]) + point[1]);
    const controls = mode === 'bezier' ? definition.handles : definition.points;
    const lines =
      mode === 'bezier'
        ? definition.handles
            .map((point, i) => {
              const start = curvePlotCoordinates(data, i, i ? b : a),
                end = at(point);
              return `<path d="M${start.join(' ')}L${end.join(' ')}" />`;
            })
            .join('')
        : '';
    return `<g class="animation-curve-controls${data.shared ? '' : ` axis-${'xyz'[axis]}`}">${lines}${controls
      .map((point, index) => {
        const [x, y] = at(point),
          editable = mode === 'bezier' || (index > 0 && index < controls.length - 1);
        return editable
          ? `<g data-drawing-control="${index}"><circle class="control-hit" cx="${x}" cy="${y}" r="9" /><circle class="${drag?.index === index ? 'is-selected' : ''}" cx="${x}" cy="${y}" r="4" /></g>`
          : `<circle cx="${x}" cy="${y}" r="3" />`;
      })
      .join('')}${mode === 'bezier' ? jointsMarkup(data, definition, axis) : ''}</g>`;
  }
  function refresh() {
    const context = getContext(),
      modes = root.querySelector('.animation-custom-modes');
    if (pendingPoint && (!valid(pendingPoint) || context?.curve !== pendingPoint.context.curve)) cancelPendingPoint();
    if (!context || !modes) {
      if (drag) finish(true);
      return;
    }
    const mode = context.curve.editorMode || 'function';
    const availableModes = animationCurveModes(context.project),
      molang = !animationCurveOptions(context.project)?.nativeCurves;
    modes.style.setProperty('--curve-mode-index', String(Math.max(0, availableModes.indexOf(mode))));
    for (const button of modes.querySelectorAll('[data-curve-mode]')) {
      const selected = button.dataset.curveMode === mode;
      button.setAttribute('aria-selected', String(selected));
      button.tabIndex = selected ? 0 : -1;
    }
    const active = isDrawingCurve(context.curve),
      options = root.querySelector('[data-fourier-options]');
    options.hidden = !active || !molang;
    graph().classList.toggle('is-drawing-editable', active);
    const preview = root.querySelector('[data-animation-molang-preview]');
    if (preview) {
      preview.disabled = active;
      preview.setAttribute(
        'aria-pressed',
        String(active || Boolean(context.project.formatData?.animationMolangPreview))
      );
      preview.title = t(active ? 'ui.animation-fourier-molang' : 'ui.animation-molang-preview');
    }
    refreshSource();
    if (!active) return;
    if (molang) {
      const settings = fourierSettings(drawingProfile(context.curve).settings);
      for (const input of options.querySelectorAll('[data-fourier-setting]'))
        if (input !== root.ownerDocument.activeElement) input.value = String(settings[input.dataset.fourierSetting]);
      const fits = [0, 1, 2].map((axis) => drawingFit(context.curve, axis));
      options.querySelector('[data-fourier-terms]').textContent = String(Math.max(...fits.map((fit) => fit.order)));
      const output = options.querySelector('[data-fourier-error]');
      output.textContent = String(Number(Math.max(...fits.map((fit) => fit.error)).toPrecision(5)));
      output.classList.toggle(
        'is-over-tolerance',
        fits.some((fit) => !fit.converged)
      );
    }
    const axis = getAxis(),
      data = transitionPlot(svg());
    for (const line of graph().querySelectorAll('[data-curve-series]')) {
      line.classList.toggle('is-muted', !drawingShared(context.curve) && line.dataset.curveSeries !== 'xyz'[axis]);
      line.classList.toggle('is-selected', !drawingShared(context.curve) && line.dataset.curveSeries === 'xyz'[axis]);
    }
    for (const path of graph().querySelectorAll('[data-curve-fit-series]'))
      path.classList.toggle('is-muted', !drawingShared(context.curve) && path.dataset.curveFitSeries !== 'xyz'[axis]);
    svg()?.querySelector('.animation-curve-controls')?.remove();
    if (data?.drawing)
      svg().insertAdjacentHTML('beforeend', controlMarkup(data, drawingDefinition(context.curve, axis), axis, mode));
  }
  function chooseMode(mode, target) {
    const context = getContext();
    if (
      !context ||
      !animationCurveModes(context.project).includes(mode) ||
      (context.curve.editorMode || 'function') === mode
    )
      return;
    if (drag) finish(false);
    onEnd();
    previousHits = '';
    const result = linkedChange(setDrawingMode(context.curve, mode), null, true, true);
    onChange(result.curve, target, result.neighbors);
    onEnd();
  }
  function cycleMode(delta, target) {
    const modes = animationCurveModes(getContext()?.project),
      current = modes.indexOf(getContext()?.curve.editorMode || 'function');
    chooseMode(modes[(Math.max(0, current) + delta + modes.length) % modes.length], target);
  }
  root.addEventListener('click', (event) => {
    if (event.target.closest('[data-drawing-source-toggle]')) {
      const context = getContext();
      if (!context || !isDrawingCurve(context.curve)) return;
      const key = sourceKey(context);
      if (expandedSources.has(key)) expandedSources.delete(key);
      else expandedSources.add(key);
      refreshSource();
      return;
    }
    const button = event.target.closest('[data-curve-mode]');
    if (button) chooseMode(button.dataset.curveMode, button.parentElement);
  });
  root.addEventListener(
    'wheel',
    (event) => {
      const modes = event.target.closest('.animation-custom-modes');
      if (!modes || !getContext() || !event.deltaY) return;
      event.preventDefault();
      event.stopPropagation();
      cycleMode(Math.sign(event.deltaY), modes);
    },
    { passive: false }
  );
  root.addEventListener('keydown', (event) => {
    const joint = event.target.closest('[data-bezier-joint]');
    if (joint && ['Enter', ' '].includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
      toggleJoint(Number(joint.dataset.bezierJoint));
      return;
    }
    const modes = event.target.closest('.animation-custom-modes');
    if (!modes || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    cycleMode(['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 : 1, modes);
    modes.querySelector('[aria-selected="true"]')?.focus();
  });
  root.addEventListener('input', (event) => {
    const input = event.target,
      context = getContext();
    if (
      !context ||
      !isDrawingCurve(context.curve) ||
      !input.matches('[data-fourier-setting]') ||
      !Number.isFinite(input.valueAsNumber)
    )
      return;
    onChange(setDrawingSettings(context.curve, { [input.dataset.fourierSetting]: input.valueAsNumber }), input);
  });
  root.addEventListener('focusout', (event) => {
    if (event.target.matches('[data-fourier-setting]')) onEnd();
  });
  root.addEventListener(
    'blur',
    (event) => {
      if (event.target.matches('[data-fourier-setting]')) onEnd();
    },
    true
  );
  root.addEventListener('change', (event) => {
    const input = event.target,
      context = getContext();
    if (!input.matches('[data-fourier-setting]') || !isDrawingCurve(context?.curve)) return;
    input.value = String(fourierSettings(drawingProfile(context.curve).settings)[input.dataset.fourierSetting]);
  });

  function start(index, event, context, definition, added = false) {
    const element = svg(),
      data = transitionPlot(element),
      axis = getAxis();
    if (!data?.drawing) return;
    onEnd();
    drag = {
      context,
      selection: JSON.stringify(context.selection),
      axis,
      definition: structuredClone(definition),
      original: context.curve,
      index,
      mode: context.curve.editorMode,
      pointerId: event.pointerId,
      element,
      data,
      a: data.endpoints[0][axis],
      b: data.endpoints[1][axis],
      token: root,
      last: null,
      down: curvePlotPoint(element, event.clientX, event.clientY, data),
      startX: event.clientX,
      startY: event.clientY,
      moved: false
    };
    const neighbor =
      context.curve.editorMode === 'bezier' &&
      adjacentBezier(
        context.clip.tracks[context.selection.uid],
        context.selection.channel,
        context.selection.from,
        context.selection.to,
        index
      );
    drag.originalNeighbors = neighbor ? [{ from: neighbor.from, to: neighbor.to, curve: neighbor.curve }] : [];
    graph().dataset.plotMinimum = String(data.minimum);
    graph().dataset.plotMaximum = String(data.maximum);
    graph().classList.add('is-curve-dragging');
    try {
      root.setPointerCapture(event.pointerId);
    } catch {
      /* Synthetic isolated test pointer. */
    }
    if (added) onChange(setDrawingDefinition(context.curve, axis, definition), drag.token);
    refresh();
  }
  function selectHitAxis(hits) {
    const signature = hits.join(','),
      current = getAxis();
    const axis =
      signature === previousHits && hits.includes(current) ? hits[(hits.indexOf(current) + 1) % hits.length] : hits[0];
    previousHits = signature;
    onEnd();
    selectAxis(axis);
    refresh();
  }
  function addCurvePoint(event) {
    const context = getContext(),
      element = svg(),
      axis = getAxis();
    const definition = drawingDefinition(context.curve, axis);
    if (definition.points.length >= 128) return;
    const data = transitionPlot(element),
      point = curvePlotPoint(element, event.clientX, event.clientY);
    if (!point || point[0] <= 0 || point[0] >= 1 || definition.points.some(([x]) => Math.abs(x - point[0]) < 1e-5))
      return;
    const [x, y] = point;
    const points = [...definition.points, [x, y - curveBaseline(data, axis, x)]].sort((a, b) => a[0] - b[0]);
    start(
      points.findIndex((point) => point[0] === x),
      event,
      context,
      { ...definition, points },
      true
    );
  }
  root.addEventListener('pointerdown', (event) => {
    const context = getContext(),
      element = event.target.closest('[data-animation-easing-curve] svg');
    if (!context || !isDrawingCurve(context.curve) || !element || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const joint = event.target.closest('[data-bezier-joint]');
    if (joint) {
      toggleJoint(Number(joint.dataset.bezierJoint));
      return;
    }
    cancelPendingPoint();
    const control = event.target.closest('[data-drawing-control]'),
      definition = drawingDefinition(context.curve, getAxis());
    if (control && context.curve.editorMode === 'bezier') {
      previousHits = '';
      start(Number(control.dataset.drawingControl), event, context, definition);
      return;
    }
    const hits = hitTransitionCurves(element, event.clientX, event.clientY);
    if (context.curve.editorMode === 'bezier') {
      if (hits.length) selectHitAxis(hits);
      else previousHits = '';
      return;
    }
    if (hits.length > 1) {
      // Overlapping lines reserve a click for axis selection. Insertion waits
      // for real movement, so cycling axes never creates points or history.
      pendingPoint = {
        context,
        selection: JSON.stringify(context.selection),
        hits,
        event,
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        axis: getAxis(),
        control: control ? Number(control.dataset.drawingControl) : null
      };
      try {
        root.setPointerCapture(event.pointerId);
      } catch {
        /* Synthetic isolated test pointer. */
      }
      return;
    }
    previousHits = '';
    if (control) {
      start(Number(control.dataset.drawingControl), event, context, definition);
      return;
    }
    if (hits.length && hits[0] !== getAxis()) selectAxis(hits[0]);
    addCurvePoint(event);
  });
  function move(event) {
    if (pendingPoint?.pointerId === event.pointerId) {
      if (!valid(pendingPoint) || getContext()?.curve !== pendingPoint.context.curve) {
        cancelPendingPoint();
        return;
      }
      if (Math.hypot(event.clientX - pendingPoint.startX, event.clientY - pendingPoint.startY) < 2) return;
      const gesture = pendingPoint;
      pendingPoint = null;
      previousHits = '';
      if (!gesture.hits.includes(getAxis())) selectAxis(gesture.hits[0]);
      if (gesture.control !== null && gesture.axis === getAxis()) {
        start(gesture.control, gesture.event, getContext(), drawingDefinition(getContext().curve, getAxis()));
      } else addCurvePoint(gesture.event);
      if (!drag) {
        releasePointer(gesture.pointerId);
        return;
      }
    }
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (!valid()) {
      finish(false);
      return;
    }
    if (!drag.moved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 2) return;
    drag.moved = true;
    const point = curvePlotPoint(drag.element, event.clientX, event.clientY, drag.data);
    if (!point) return;
    event.preventDefault();
    const definition = structuredClone(drag.definition),
      positions = drag.mode === 'bezier' ? definition.handles : definition.points;
    const low = drag.mode === 'bezier' ? (drag.index === 0 ? 0 : positions[0][0]) : positions[drag.index - 1][0] + 1e-5;
    const high =
      drag.mode === 'bezier' ? (drag.index === 1 ? 1 : positions[1][0]) : positions[drag.index + 1][0] - 1e-5;
    const original = positions[drag.index];
    let x = Math.max(low, Math.min(high, original[0] + point[0] - drag.down[0]));
    let absoluteY = curveBaseline(drag.data, drag.axis, original[0]) + original[1] + point[1] - drag.down[1];
    if (drag.mode === 'bezier' && event.ctrlKey) {
      const side = drag.index,
        anchorY = drag.data.endpoints[side][drag.axis];
      const anchor = curvePlotCoordinates(drag.data, side, anchorY);
      const opposite = curvePlotCoordinates(drag.data, 1 - side, drag.data.endpoints[1 - side][drag.axis]);
      const snapped = snapBezierHandle(anchor, opposite, curvePlotCoordinates(drag.data, x, absoluteY));
      const [snappedX, snappedY] = curvePlotValue(drag.data, ...snapped);
      x = Math.max(low, Math.min(high, snappedX));
      absoluteY = anchorY + (snappedY - anchorY) * (snappedX === side ? 1 : (x - side) / (snappedX - side));
    }
    const y = absoluteY - curveBaseline(drag.data, drag.axis, x);
    const signature = `${x}:${y}`;
    if (drag.last === signature || !Number.isFinite(y)) return;
    drag.last = signature;
    positions[drag.index] = [x, y];
    const result = linkedChange(setDrawingDefinition(getContext().curve, drag.axis, definition), drag.index);
    onChange(result.curve, drag.token, result.neighbors);
  }
  function finish(cancelled) {
    if (!drag) return;
    const gesture = drag;
    drag = null;
    const currentGraph = graph();
    if (currentGraph) {
      delete currentGraph.dataset.plotMinimum;
      delete currentGraph.dataset.plotMaximum;
      currentGraph.classList.remove('is-curve-dragging');
    }
    if (cancelled && getContext()?.clip === gesture.context.clip)
      onChange(gesture.original, gesture.token, gesture.originalNeighbors);
    releasePointer(gesture.pointerId);
    onEnd();
    const context = getContext();
    if (context && isDrawingCurve(context.curve)) {
      renderTransitionCurve(root, context.clip, context.selection, context.project);
      refresh();
    }
  }
  win.addEventListener('pointermove', move, { passive: false });
  win.addEventListener('pointerup', (event) => {
    if (pendingPoint?.pointerId === event.pointerId) {
      move(event);
      if (pendingPoint) {
        const { hits } = pendingPoint;
        cancelPendingPoint();
        selectHitAxis(hits);
      }
    }
    if (drag?.pointerId === event.pointerId) {
      move(event);
      finish(false);
    }
  });
  win.addEventListener('pointercancel', (event) => {
    if (pendingPoint?.pointerId === event.pointerId) cancelPendingPoint();
    if (drag?.pointerId === event.pointerId) finish(true);
  });
  win.addEventListener(
    'keydown',
    (event) => {
      if ((drag || pendingPoint) && event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        cancelPendingPoint();
        finish(true);
      }
    },
    true
  );
  root.addEventListener('contextmenu', (event) => {
    const control = event.target.closest('[data-drawing-control]'),
      context = getContext();
    if (!context || !isDrawingCurve(context.curve) || !event.target.closest('[data-animation-easing-curve]')) return;
    event.preventDefault();
    event.stopPropagation();
    onEnd();
    if (control && context.curve.editorMode === 'curve') {
      const definition = drawingDefinition(context.curve, getAxis()),
        index = Number(control.dataset.drawingControl);
      if (index > 0 && index < definition.points.length - 1)
        onChange(
          setDrawingDefinition(context.curve, getAxis(), { points: definition.points.filter((_, i) => i !== index) }),
          root
        );
      onEnd();
      return;
    }
    if (!drawingShared(context.curve)) {
      const hits = hitTransitionCurves(svg(), event.clientX, event.clientY);
      if (hits.length && !hits.includes(getAxis())) selectAxis(hits[0]);
    }
    const identity = sourceKey(context),
      axis = getAxis();
    showContextMenu(event, {
      source: graph(),
      icons: false,
      items: [
        {
          label: 'ui.reset',
          action: () => {
            const current = getContext();
            if (!current || sourceKey(current) !== identity || current.curve.editorMode !== context.curve.editorMode)
              return;
            onEnd();
            const result = linkedChange(resetDrawing(current.curve, axis), null, true);
            onChange(result.curve, root, result.neighbors);
            onEnd();
          }
        }
      ]
    });
  });
  function forgetProject(projectUuid) {
    const prefix = JSON.stringify([projectUuid]).slice(0, -1) + ',';
    for (const key of expandedSources) if (key.startsWith(prefix)) expandedSources.delete(key);
    if (
      [getContext(), drag?.context, pendingPoint?.context].some((item) => item?.project.projectUuid === projectUuid)
    ) {
      const pointerId = drag?.pointerId ?? pendingPoint?.pointerId;
      if (pointerId !== undefined && root.hasPointerCapture(pointerId)) root.releasePointerCapture(pointerId);
      drag = pendingPoint = null;
      previousHits = '';
      sourceEditor.hide();
    }
  }
  return { refresh, linkedChange, forgetProject };
}
