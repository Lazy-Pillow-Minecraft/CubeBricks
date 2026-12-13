import { TOOL_REGISTRY, PAINT_TOOLS, PAINT_ERASE_TOOLS } from './tool-registry.js';
import { shapeRegistry } from '../shapes/builtins.js';
import { formatRules } from '../common/core/format-constraints.js';
import { configRegistry, TOOL_TRANSFORM_SPACE } from '../common/config/app-config.js';
import { createBoneRenderControl } from '../screen/bone/bone-render-control.js';

const DEFAULT_TOOLS = { edit: 'move', uv: 'faceSelect', paint: 'brush', animate: 'move' };

export function createToolModeController({
  state,
  $,
  $$,
  inspectorController,
  exitSubdivisionEdit,
  renderOutliner,
  renderInspector,
  renderScene,
  toast,
  sceneCanvas,
  cancelKnifeSelection,
  clearPaintGradientSelection,
  endPointerDrag,
  getTexturePaintDrag,
  endTexturePaintPointer,
  selectedTopLevelNodes,
  paintToolErasing,
  paintSetting,
  getKnifePreviewLabel,
  refreshPaintPreviews = () => {},
  updateTransformSpaceButtons,
  updateRotationModeButtons,
  updateScaleHandleModeButtons,
  updateMultiTransformModeButtons,
  getDockManager,
  finishPaintSelection,
  saveProjectTools,
  refreshToolbox = () => {},
  syncImageWorkspace = () => {}
}) {
  let temporaryPaintTool = null;
  const boneRenderControl = createBoneRenderControl({
    state,
    $,
    renderScene,
    closeRenderMenu: () => setRenderModeMenu(false)
  });
  const renderModesBeforePaint = new WeakMap();
  function toolSupportsMode(tool, mode = state.mode) {
    if (state.project.formatId === 'image' && tool === 'symmetrySmear') return false;
    const registered = TOOL_REGISTRY[tool]?.modes.includes(mode);
    if (!registered) return false;
    if (tool === 'faceSelect') return state.separateUvMode ? mode === 'uv' : mode === 'edit';
    return mode !== 'uv';
  }

  function applyModePanelVisibility() {
    if (!getDockManager()) return;
    if (state.separateUvMode && state.mode === 'edit') {
      for (const id of ['texture', 'uvPreview']) {
        const panel = getDockManager().get(id);
        if (panel) panel.element.hidden = true;
      }
      getDockManager().refreshZones();
    }
  }

  function setMode(mode, { restoringProject = false } = {}) {
    if (state.project.formatId === 'bedrock_particle') mode = 'particle';
    else if (mode === 'particle') mode = 'edit';
    if (['minecraft_skin', 'image'].includes(state.project.formatId)) mode = 'paint';
    if (mode === 'display' && state.project.formatId !== 'java_block_item') mode = 'edit';
    if (mode === 'animate' && state.project.formatId === 'java_block_item') mode = 'display';
    if (mode === 'uv' && !state.separateUvMode) mode = 'edit';
    if (!restoringProject && state.mode === 'paint' && mode !== 'paint') finishPaintSelection?.();
    if (mode === 'paint' && inspectorController.subdivisionSession) exitSubdivisionEdit(false);
    if (mode === 'paint' && (restoringProject || state.mode !== 'paint')) {
      if (!renderModesBeforePaint.has(state.project)) renderModesBeforePaint.set(state.project, state.renderMode);
      state.renderMode = 'textured';
    } else if (
      mode !== 'paint' &&
      (restoringProject || state.mode === 'paint') &&
      renderModesBeforePaint.has(state.project)
    ) {
      state.renderMode = renderModesBeforePaint.get(state.project);
      renderModesBeforePaint.delete(state.project);
    }
    const previousMode = state.mode;
    state.mode = mode;
    if (mode === 'animate') {
      state.selectedUids = new Set(
        [...state.selectedUids]
          .map((uid) =>
            state.project.getNode(uid)?.type === 'group' ? uid : state.project.getGroupChain(uid).at(-1)?.uid
          )
          .filter(Boolean)
      );
      state.selectedUid = [...state.selectedUids].at(-1) || null;
      state.selectedCurveNodeIndex = null;
      state.selectedModifierUid = null;
      state.selectedGenerated = null;
    }
    $('#displaySettingsPlaceholder').hidden = mode !== 'display';
    $('#paintShapeMenu').hidden = true;
    $('#paintShapeModeButton').setAttribute('aria-expanded', 'false');
    $('#paintSelectionModeMenu').hidden = true;
    $('#paintSelectionModeButton').setAttribute('aria-expanded', 'false');
    if (mode === 'animate') {
      $('#shapeCreateMenu').hidden = true;
      $('[data-action="toggleShapeCreate"]').setAttribute('aria-expanded', 'false');
    }
    updateRenderModeControl();
    if (!restoringProject) renderOutliner();
    document.body.dataset.editorMode = mode;
    if (mode !== 'animate') state.timelineScrubbing = false;
    if (mode !== 'paint') {
      $('#textureBrushCursor').hidden = true;
      $('#texturePreview').style.cursor = '';
    }
    syncImageWorkspace();
    getDockManager()?.setMode(state.project.formatId === 'image' ? 'image' : mode);
    applyModePanelVisibility();
    $$('.mode-tab').forEach((button) => button.classList.toggle('active', button.dataset.mode === mode));
    updateToolVisibility();
    if (restoringProject || mode !== previousMode || !toolSupportsMode(state.tool, mode)) restoreModeTool();
    else updateToolOptions();
    $('#viewLabel').textContent =
      mode === 'particle'
        ? 'ui.particle-project'
        : mode === 'paint'
          ? '三維繪畫'
          : mode === 'uv'
            ? 'UV 編輯'
            : mode === 'animate'
              ? '動畫編輯'
              : mode === 'display'
                ? '顯示設置'
                : '實體著色';
    if (!restoringProject && mode === 'paint') activateDock('palette', { expand: false });
    if (!restoringProject && mode === 'animate') activateDock('timeline', { expand: false });
    // Project activation rebuilds texture state and calls renderAll afterwards.
    // Applying the mode here must not draw once with the previous atlas first.
    if (!restoringProject) {
      renderInspector();
      renderScene();
    }
    if (!restoringProject)
      toast(
        { edit: '編輯模式', uv: 'UV 編輯模式', paint: '繪畫模式', animate: '動畫編輯', display: '顯示設置（開發中）' }[
          mode
        ]
      );
  }

  function updateToolVisibility() {
    $$('.tool[data-tool]').forEach((button) => {
      button.hidden = !toolSupportsMode(button.dataset.tool);
      button.disabled = button.dataset.tool === 'knife' && Boolean(inspectorController.subdivisionSession);
      button.setAttribute('aria-disabled', String(button.disabled));
    });
  }

  function restoreModeTool() {
    temporaryPaintTool = null;
    state.paintTemporaryErase = false;
    const remembered = state.toolsByMode[state.mode];
    const usable = toolSupportsMode(remembered) && (remembered !== 'knife' || !inspectorController.subdivisionSession);
    const tool = usable ? remembered : DEFAULT_TOOLS[state.mode];
    if (tool) setTool(tool, { remember: false, render: false });
    else updateToolOptions();
  }

  function setTool(tool, { temporary = false, remember = !temporary, render = true } = {}) {
    if (!toolSupportsMode(tool) || (tool === 'knife' && inspectorController.subdivisionSession)) {
      if (tool === 'knife' && inspectorController.subdivisionSession) toast('細分編輯期間不能使用刀具');
      return;
    }
    if (!temporary && tool !== 'vertexSnap') state.vertexSnapSource = null;
    if (!temporary && tool !== 'knife') cancelKnifeSelection(false);
    if (!temporary && tool !== 'gradient') clearPaintGradientSelection();
    if (!temporary && tool === 'gradient' && state.tool !== 'gradient') {
      state.paintGradientStop = 'start';
      state.paintGradientStart = state.paintColor;
    }
    if (state.tool === 'paintSelection' && tool !== 'paintSelection') finishPaintSelection?.();
    const leavingNodeSelection =
      tool === 'toolbox' && (state.selectedCurveNodeIndex !== null || state.selectedModifierUid !== null);
    state.tool = tool;
    if (tool === 'toolbox') {
      state.selectedCurveNodeIndex = null;
      state.selectedModifierUid = null;
      state.selectedModifierNodeUid = null;
    }
    const spaceKey = TOOL_TRANSFORM_SPACE[tool];
    state.transformSpace = spaceKey ? configRegistry.get(spaceKey) : 'self';
    if (remember && state.toolsByMode[state.mode] !== tool) {
      state.toolsByMode = { ...state.toolsByMode, [state.mode]: tool };
      saveProjectTools?.();
    }
    if (['line', 'rectangle', 'ellipse'].includes(tool)) state.paintShapeTool = tool;
    sceneCanvas.classList.toggle('is-knife', tool === 'knife');
    $$('.tool[data-tool]').forEach((button) => button.classList.toggle('active', button.dataset.tool === tool));
    $('#paintShapeButton').classList.toggle('active', ['line', 'rectangle', 'ellipse'].includes(tool));
    updateToolOptions();
    if (render && leavingNodeSelection) {
      renderInspector();
      renderOutliner();
    }
    if (render) renderScene();
  }

  function finishHeldPaintStroke() {
    // Commit with the original stroke settings before changing tool or erasure.
    if (state.dragging?.type === 'texture-paint-3d') {
      const drag = state.dragging;
      endPointerDrag({
        pointerId: drag.pointerId,
        currentTarget: sceneCanvas,
        clientX: drag.latestClient?.[0],
        clientY: drag.latestClient?.[1]
      });
    }
    if (getTexturePaintDrag()) endTexturePaintPointer({ pointerId: getTexturePaintDrag().pointerId });
  }

  function beginTemporaryEyedropper() {
    if (temporaryPaintTool || state.mode !== 'paint' || state.tool === 'eyedropper') return false;
    finishHeldPaintStroke();
    temporaryPaintTool = state.tool;
    setTool('eyedropper', { temporary: true });
    return true;
  }

  function endTemporaryEyedropper() {
    if (!temporaryPaintTool) return false;
    const previous = temporaryPaintTool;
    temporaryPaintTool = null;
    if (state.mode === 'paint' && toolSupportsMode(previous, 'paint')) setTool(previous, { temporary: true });
    return true;
  }

  function refreshPaintEraseMode() {
    updateToolOptions();
    refreshPaintPreviews();
    renderScene();
  }

  function beginTemporaryErase() {
    if (state.mode !== 'paint' || !PAINT_ERASE_TOOLS.includes(state.tool) || state.paintTemporaryErase) return false;
    finishHeldPaintStroke();
    // A held key overrides erasure without rewriting any tool's saved setting.
    state.paintTemporaryErase = true;
    refreshPaintEraseMode();
    return true;
  }

  function endTemporaryErase() {
    if (!state.paintTemporaryErase) return false;
    finishHeldPaintStroke();
    state.paintTemporaryErase = false;
    refreshPaintEraseMode();
    return true;
  }

  function togglePaintErase() {
    if (state.mode !== 'paint' || !PAINT_ERASE_TOOLS.includes(state.tool)) return false;
    finishHeldPaintStroke();
    if (state.tool === 'brush') state.paintBrushErase = !state.paintBrushErase;
    else state.paintToolSettings[state.tool].erase = !state.paintToolSettings[state.tool].erase;
    refreshPaintEraseMode();
    return true;
  }

  function updateToolOptions() {
    const rules = formatRules(state.project);
    const imageProject = state.project.formatId === 'image';
    for (const button of $('#shapeCreateMenu')?.querySelectorAll?.('[data-create-shape]') || []) {
      button.disabled = shapeRegistry.get(button.dataset.createShape)?.supportsFormat(rules) === false;
      if (button.disabled) {
        button.title = '当前模型格式暂不支持此 Shape';
        button.dataset.formatUnsupported = 'true';
      } else if (button.dataset.formatUnsupported) {
        button.removeAttribute('title');
        delete button.dataset.formatUnsupported;
      }
    }
    const lane = $('#toolOptionsLane');
    const labels = {
      move: '移動',
      resize: '縮放',
      rotate: '旋轉',
      pivot: '移動樞軸',
      vertexSnap: '頂點捕捉',
      knife: '刀具切割',
      toolbox: 'ui.toolbox',
      faceSelect: '面選擇',
      brush: '畫筆',
      symmetrySmear: '對稱塗抹',
      paintSelection: '繪畫選區',
      line: '直線',
      rectangle: '矩形',
      ellipse: '橢圓',
      fill: '油漆桶',
      gradient: '漸變',
      eyedropper: '取色器'
    };
    const paintTool = PAINT_TOOLS.includes(state.tool);
    if (state.paintSelectionMode === 'transform') state.paintSelectionMode = 'rectangle';
    const shapeNames = { line: '直線', rectangle: '矩形', ellipse: '橢圓' };
    const shapeTool = state.paintShapeTool || 'line';
    $('#paintShapeButton').title = `圖形繪製（目前：${shapeNames[shapeTool]}）`;
    $('#paintShapeButton').dataset.shape = shapeTool;
    $('#paintShapeModeButton').textContent = shapeNames[shapeTool];
    $('#paintShapeModeButton').dataset.shape = shapeTool;
    $$('[data-paint-shape]').forEach((button) =>
      button.classList.toggle('active', button.dataset.paintShape === shapeTool)
    );
    const selectionNames = { rectangle: '拉框', brush: '塗抹', lasso: '自由圈選' };
    $('#paintSelectionModeButton').textContent = selectionNames[state.paintSelectionMode] || selectionNames.rectangle;
    $('#paintSelectionModeButton').dataset.selectionShape = state.paintSelectionMode;
    $$('[data-paint-selection-mode]').forEach((button) =>
      button.classList.toggle('active', button.dataset.paintSelectionMode === state.paintSelectionMode)
    );
    lane.hidden = state.mode === 'display' || !labels[state.tool];
    refreshToolbox();
    $('#transformSpaceControl').hidden = !['move', 'rotate', 'pivot'].includes(state.tool);
    $('#rotationModeControl').hidden = state.tool !== 'rotate' || state.transformSpace !== 'self';
    $('#multiTransformModeControl').hidden =
      selectedTopLevelNodes().length < 2 || !['move', 'rotate'].includes(state.tool);
    $('#scaleHandleModeControl').hidden = state.tool !== 'resize';
    $('#vertexSnapModeControl').hidden = state.tool !== 'vertexSnap';
    $('#vertexSnapIntersectionControl').hidden = state.tool !== 'vertexSnap';
    $('#vertexSnapRotationControl').hidden = state.tool !== 'vertexSnap' || state.vertexSnapMode !== 'rotate';
    $('#vertexSnapStatus').hidden = state.tool !== 'vertexSnap';
    $('#vertexSnapStatus').textContent = state.vertexSnapSource
      ? state.vertexSnapIntersections
        ? '再選目標頂點或交點'
        : '再選目標頂點'
      : '先選來源頂點';
    $('#knifeStatus').hidden = state.tool !== 'knife';
    $('#paintToolOptions').hidden = !paintTool && state.tool !== 'paintSelection';
    $('#paintShapeModeControl').hidden = !['line', 'rectangle', 'ellipse'].includes(state.tool);
    $('#paintShapeFillControl').hidden = !['rectangle', 'ellipse'].includes(state.tool);
    $('#paintShapeFilled').checked = state.paintShapeFilled;
    $('#paintSelectionModeControl').hidden = state.tool !== 'paintSelection';
    $('#paintSelectionBrushControl').hidden = state.tool !== 'paintSelection' || state.paintSelectionMode !== 'brush';
    $('#paintSelectionSymmetryControl').hidden = state.tool !== 'paintSelection';
    $('#paintSelectionSamplingControl').hidden = state.tool !== 'paintSelection';
    $('#paintSelectionSampling').value = state.paintSelectionSampling;
    for (const id of [
      '#paintSelectionCopy',
      '#paintSelectionRotateLeft',
      '#paintSelectionRotateRight',
      '#paintSelectionFlipX',
      '#paintSelectionFlipY'
    ])
      $(id).hidden = state.tool !== 'paintSelection';
    $('#paintSelectionCopy').textContent = `複製像素：${state.paintSelectionCopy ? '開' : '關'}`;
    $('#paintSelectionClear').hidden = state.tool !== 'paintSelection';
    $('#paintSelectionMode').value = state.paintSelectionMode;
    $('#paintSelectionBrushSize').value = String(state.paintSelectionBrushSize);
    $('#paintSelectionSymmetry').checked = state.paintSelectionSymmetry;
    for (const selector of [
      '#paintEraseControl',
      '#paintBrushSize',
      '#paintBrushShapeControl',
      '#paintBrushAaControl',
      '#paintBrushDepthControl',
      '#paintBrushOverlayControl',
      '#paintBrushOpacity',
      '#paintBucketScopeControl',
      '#paintBucketSingleFaceControl',
      '#paintGradientModeControl',
      '#paintGradientPaletteControl',
      '#paintGradientStartControl',
      '#paintGradientStartAlphaControl',
      '#paintGradientEndControl',
      '#paintGradientEndAlphaControl'
    ]) {
      const control = $(selector);
      if (state.tool === 'paintSelection') control.closest('label,button')?.setAttribute('data-selection-hidden', '');
      else control.closest('label,button')?.removeAttribute('data-selection-hidden');
    }
    $('#paintEraseControl').hidden = !PAINT_ERASE_TOOLS.includes(state.tool);
    $('#paintEraseMode').checked = paintToolErasing();
    $('#paintBrushSize').disabled = ['eyedropper', 'fill', 'gradient'].includes(state.tool);
    $('#paintBrushOpacity').disabled = state.tool === 'eyedropper';
    $('#paintBrushSize').closest('label').hidden = state.tool === 'eyedropper';
    $('#paintBrushOpacity').closest('label').hidden = state.tool === 'eyedropper';
    $('#paintBucketScopeControl').hidden = state.tool !== 'fill' || imageProject;
    $('#imageBucketScopeControl').hidden = state.tool !== 'fill' || !imageProject;
    const brushTipTool = ['brush', 'symmetrySmear'].includes(state.tool);
    $('#paintBrushShapeControl').hidden = !brushTipTool;
    $('#paintBrushAaControl').hidden = !brushTipTool || state.paintBrushShape !== 'circle';
    $('#paintBrushDepthControl').hidden = !brushTipTool;
    $('#paintBrushOverlayControl').hidden = !brushTipTool;
    $('#paintSymmetryAllLayersControl').hidden = state.tool !== 'symmetrySmear';
    $('#paintSymmetryIncludeTransparentControl').hidden = state.tool !== 'symmetrySmear';
    $('#paintSymmetryAllLayers').checked = state.paintSymmetryAllLayers;
    $('#paintSymmetryIncludeTransparent').checked = state.paintSymmetryIncludeTransparent;
    $('#paintBucketSingleFaceControl').hidden =
      state.tool !== 'fill' || imageProject || !['color', 'contiguous'].includes(state.paintBucketScope);
    const gradientTool = state.tool === 'gradient';
    $('#paintGradientModeControl').hidden = !gradientTool;
    $('#paintGradientPaletteControl').hidden = !gradientTool;
    $('#paintGradientStartControl').hidden = !gradientTool;
    $('#paintGradientStartAlphaControl').hidden = !gradientTool;
    $('#paintGradientEndControl').hidden = !gradientTool;
    $('#paintGradientEndAlphaControl').hidden = !gradientTool;
    $('#paintGradientStartControl').disabled = state.paintGradientPalette;
    $('#paintGradientEndControl').disabled = state.paintGradientPalette;
    $('#paintGradientStartAlpha').disabled = state.paintGradientPalette;
    $('#paintGradientEndAlpha').disabled = state.paintGradientPalette;
    $('#snapButton').hidden =
      state.mode === 'display' ||
      paintTool ||
      state.tool === 'paintSelection' ||
      (state.tool === 'toolbox' && (state.mode !== 'edit' || state.toolboxCategory !== 'scale'));
    const knifePreview = getKnifePreviewLabel();
    $('#knifeStatus').textContent = knifePreview
      ? `預覽：${knifePreview}`
      : state.knifeSelection
        ? '選擇橫切或豎切'
        : '選擇切割點';
    if (!lane.hidden) $('#toolContext').textContent = labels[state.tool];
    if (document.activeElement !== $('#paintBrushSize')) $('#paintBrushSize').value = String(paintSetting().size);
    if (document.activeElement !== $('#paintBrushShape')) $('#paintBrushShape').value = state.paintBrushShape;
    $('#paintBrushAa').checked = state.paintBrushAa;
    if (document.activeElement !== $('#paintBrushDepth')) $('#paintBrushDepth').value = String(state.paintBrushDepth);
    $('#paintBrushOverlay').checked = state.paintBrushOverlay;
    if (document.activeElement !== $('#paintBrushOpacity'))
      $('#paintBrushOpacity').value = String(paintSetting().opacity);
    if (document.activeElement !== $('#paintBucketScope')) $('#paintBucketScope').value = state.paintBucketScope;
    if (document.activeElement !== $('#imageBucketScope')) $('#imageBucketScope').value = state.paintImageBucketScope;
    $('#paintBucketSingleFace').checked = state.paintBucketSingleFace;
    $('#paintGradientMode').value = state.paintGradientMode;
    $('#paintGradientPalette').checked = state.paintGradientPalette;
    $('#paintGradientStartControl').classList.toggle(
      'active',
      state.paintGradientStop === 'start' && !state.paintGradientPalette
    );
    $('#paintGradientEndControl').classList.toggle(
      'active',
      state.paintGradientStop === 'end' && !state.paintGradientPalette
    );
    $('#paintGradientStartControl').style.setProperty('--gradient-color', state.paintGradientStart);
    $('#paintGradientEndControl').style.setProperty('--gradient-color', state.paintGradientEnd);
    $('#paintGradientStartAlpha').value = String(state.paintGradientStartAlpha);
    $('#paintGradientEndAlpha').value = String(state.paintGradientEndAlpha);
    $('#paintBrushOpacityOutput').textContent = `${paintSetting().opacity}%`;
    $('#paintIgnoreTransparentToggle').checked = state.paintIgnoreTransparent;
    updateTransformSpaceButtons();
    updateRotationModeButtons();
    updateScaleHandleModeButtons();
    updateMultiTransformModeButtons();
    $$('[data-vertex-snap-mode]').forEach((button) =>
      button.classList.toggle('active', button.dataset.vertexSnapMode === state.vertexSnapMode)
    );
    $('#vertexSnapIntersectionToggle').classList.toggle('active', state.vertexSnapIntersections);
    $('#vertexSnapIntersectionToggle').setAttribute('aria-pressed', String(state.vertexSnapIntersections));
    $$('[data-vertex-rotation-mode]').forEach((button) =>
      button.classList.toggle('active', button.dataset.vertexRotationMode === state.vertexSnapRotationMode)
    );
  }

  const renderModeLabels = Object.freeze({ wireframe: '線框', solid: '體塊', textured: '紋理', normal: '法向' });

  function updateRenderModeControl() {
    boneRenderControl.refresh();
    const label = renderModeLabels[state.renderMode] || renderModeLabels.textured;
    const button = $('#renderModeButton');
    button.dataset.mode = state.renderMode;
    button.dataset.tooltip = `目前：${label}`;
    button.title = `目前：${label}`;
    button.setAttribute('aria-label', `目前渲染模式：${label}`);
    $$('[data-render-mode]').forEach((option) =>
      option.classList.toggle('active', option.dataset.renderMode === state.renderMode)
    );
  }

  function setRenderModeMenu(open) {
    $('#renderModeMenu').hidden = !open;
    $('#renderModeButton').setAttribute('aria-expanded', String(open));
  }

  function activateDock(name, { expand = true } = {}) {
    $$('.dock-tab').forEach((tab) => tab.classList.toggle('active', tab.dataset.dock === name));
    $$('[data-dock-view]').forEach((view) => view.classList.toggle('active', view.dataset.dockView === name));
    const imagePanel =
      state.project.formatId === 'image'
        ? { palette: 'imagePalette', texture: 'imageTextures', layers: 'imageLayers', inspector: 'imagePicker' }[name]
        : null;
    if (expand) getDockManager()?.expand(imagePanel || (name === 'palette' ? 'bottom' : name));
  }

  return {
    toolSupportsMode,
    applyModePanelVisibility,
    setMode,
    updateToolVisibility,
    setTool,
    restoreModeTool,
    beginTemporaryEyedropper,
    endTemporaryEyedropper,
    beginTemporaryErase,
    endTemporaryErase,
    togglePaintErase,
    updateToolOptions,
    updateRenderModeControl,
    setRenderModeMenu,
    activateDock
  };
}
