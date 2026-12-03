const fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os');

async function runChecks() {
  const $ = (selector) => document.querySelector(selector),
    wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  while ($('#startupCover')) await wait(25);
  $('[data-home-format="bedrock_entity"]').click();
  $('#newModelProjectForm').requestSubmit();
  await wait(80);
  const { state } = await import('./editor/state.js');
  const { BoneElement, Cube, Group, CubeBricksProject } = await import('./model.js');
  const { boneWorldPoint, boneAxis, projectBoneAxis } = await import('./common/core/bone-tree.js');
  const { WebGLSceneRenderer } = await import('./render/webgl-renderer.js');
  const bone = new BoneElement({ uid: 'editor-bone', rotation: [20, 35, 10] });
  const cube = new Cube({ uid: 'background', position: [5, 0, 0], size: [3, 3, 3] });
  const otherBone = new BoneElement({ uid: 'other-bone', position: [9, 0, 0] });
  const innerCube = new Cube({
    uid: 'inside-bone',
    position: [-0.1, 0.5, -0.1],
    size: [0.2, 0.2, 0.2],
    pivot: [0, 0, 0],
    rotation: [...bone.rotation]
  });
  const group = new Group({
    uid: 'bone-parent',
    pivot: [0, 0, 0],
    rotation: [25, 20, 35],
    children: [bone.uid, innerCube.uid]
  });
  const project = new CubeBricksProject({
    name: 'bone-editor-test',
    formatId: 'bedrock_entity',
    elements: [bone, cube, otherBone, innerCube],
    groups: [group],
    outliner: [group.uid, cube.uid, otherBone.uid]
  });
  let renderer;
  const original = WebGLSceneRenderer.prototype.drawBuffer;
  WebGLSceneRenderer.prototype.drawBuffer = function (...args) {
    if (this.canvas === $('#sceneCanvas')) renderer = this;
    return original.apply(this, args);
  };
  const transfer = new DataTransfer();
  transfer.items.add(new File([project.serialize()], 'bone-editor.cbmodel', { type: 'application/json' }));
  $('#fileInput').files = transfer.files;
  $('#fileInput').dispatchEvent(new Event('change'));
  await wait(100);
  Object.assign(state, {
    projection: 'orthographic',
    yaw: 0.6,
    pitch: 0.3,
    zoom: 2,
    target: [0, 2, 0],
    panX: 0,
    panY: 0
  });
  $('.mode-tab[data-mode="edit"]').click();
  await wait(60);
  await renderer.boneRenderer.ready;
  const inputErrors = [];
  window.addEventListener('error', (event) => inputErrors.push(event.message));
  const checks = {},
    canvas = $('#sceneCanvas');
  canvas.setPointerCapture = () => {}; // Synthetic pointers have no native capture session.
  checks.variablesHiddenInEdit = $('#molangVariablesPanel').hidden && !$('[data-stack-panel="variables"]');
  const live = () => state.project.getNode(bone.uid);
  const close = (a, b) => a.every((value, i) => Math.abs(value - b[i]) < 1e-6);
  const position = (node) => {
    const point = renderer.projectPoint(boneWorldPoint(live(), node.position, state.project)),
      rect = canvas.getBoundingClientRect();
    return { clientX: rect.left + point.x, clientY: rect.top + point.y };
  };
  const pointer = (type, point, target = canvas, extras = {}) =>
    target.dispatchEvent(
      new PointerEvent(type, { ...point, pointerId: 7, button: 0, bubbles: true, cancelable: true, ...extras })
    );
  const clickJoint = (node) => {
    const point = position(node);
    pointer('pointerdown', point);
    pointer('pointerup', point);
  };
  const key = (value, extras = {}) =>
    document.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: value,
        code: `Key${value.toUpperCase()}`,
        bubbles: true,
        cancelable: true,
        ...extras
      })
    );
  clickJoint(live().joints[0]);
  checks.cannotPickBoneFromViewport = state.selectedUid !== bone.uid;
  $('.outliner-item[data-uid="editor-bone"]').click();
  checks.outlinerSelectsElement = state.selectedUid === bone.uid && Boolean($('#inspector .bone-edit-toggle'));
  checks.boneShowsNodeStatsAndEmptyModifierSlot =
    $('#inspector [data-bone-node-count]').textContent === '2' &&
    Boolean($('#inspector .bone-modifier-slot:empty')) &&
    !$('#inspector .bone-modifier-placeholder button');
  const enterStyle = getComputedStyle($('#inspector .bone-edit-toggle'));
  checks.editButtonUsesStandardInspectorStyle =
    Boolean($('#inspector .bone-edit-toggle').closest('.inspector-action-buttons')) &&
    Number.parseFloat(enterStyle.minHeight) >= 27 &&
    enterStyle.backgroundColor !== 'rgba(0, 0, 0, 0)';
  $('#inspector .bone-edit-toggle').click();
  checks.entersEditorAndFadesWholeScene =
    state.boneEditOwnerUid === bone.uid &&
    renderer.lastCameraInput.lockedDefaultAlpha === 65 &&
    renderer.lastLockedUids.has(cube.uid) &&
    !renderer.lastCameraInput.lockedHoverFade;
  if (renderer.ghostBoneRenderer) await renderer.ghostBoneRenderer.ready;
  $('.mode-tab[data-mode="edit"]').click();
  checks.otherBoneUsesSameFadeLayer =
    renderer.ghostBoneRenderer?.buffers.has(otherBone.uid) && !renderer.boneRenderer.buffers.has(otherBone.uid);
  const cubeCenter = renderer.projectPoint([6.5, 1.5, 1.5]);
  const image = renderer.captureImageCanvas(),
    imageRect = canvas.getBoundingClientRect();
  const alpha = image
    .getContext('2d')
    .getImageData(
      Math.round((cubeCenter.x * image.width) / imageRect.width),
      Math.round((cubeCenter.y * image.height) / imageRect.height),
      1,
      1
    ).data[3];
  checks.ghostSurfaceAlphaDoesNotAccumulate = alpha >= 165 && alpha <= 167;
  const overlapPoint = renderer.projectPoint(boneWorldPoint(live(), [0, 0.6, 0], state.project));
  const layerPixel = new Uint8Array(4),
    layerSize = renderer.lockedTargetSize;
  renderer.gl.bindFramebuffer(renderer.gl.FRAMEBUFFER, renderer.lockedFramebuffer);
  renderer.gl.readPixels(
    Math.round((overlapPoint.x * layerSize.width) / imageRect.width),
    layerSize.height - 1 - Math.round((overlapPoint.y * layerSize.height) / imageRect.height),
    1,
    1,
    renderer.gl.RGBA,
    renderer.gl.UNSIGNED_BYTE,
    layerPixel
  );
  renderer.gl.bindFramebuffer(renderer.gl.FRAMEBUFFER, null);
  checks.ghostReferenceBehindBoneDoesNotCoverIt = layerPixel[3] === 0;
  const renderSettings = {
    renderType: state.project.renderType,
    renderMode: state.renderMode,
    boneRenderMode: state.boneRenderMode
  };
  const failedFades = [];
  for (const renderType of ['solid', 'solid_smooth', 'cutout', 'cutout_smooth', 'translucent', 'translucent_smooth'])
    for (const renderMode of ['solid', 'normal', 'textured'])
      for (const boneRenderMode of ['above', 'normal', 'below']) {
        state.project.renderType = renderType;
        state.renderMode = renderMode;
        state.boneRenderMode = boneRenderMode;
        $('.mode-tab[data-mode="edit"]').click();
        const sample = renderer.projectPoint([6.5, 1.5, 1.5]),
          capture = renderer.captureImageCanvas(),
          rect = canvas.getBoundingClientRect();
        const alpha = capture
          .getContext('2d')
          .getImageData(
            Math.round((sample.x * capture.width) / rect.width),
            Math.round((sample.y * capture.height) / rect.height),
            1,
            1
          ).data[3];
        if (alpha < 165 || alpha > 167) failedFades.push({ renderType, renderMode, boneRenderMode, alpha });
      }
  checks.fadeRemainsVisibleAcrossAllRenderModes = failedFades.length === 0;
  if (failedFades.length) console.log('Failed fade cases', failedFades);
  state.project.renderType = renderSettings.renderType;
  state.renderMode = renderSettings.renderMode;
  state.boneRenderMode = renderSettings.boneRenderMode;
  $('.mode-tab[data-mode="edit"]').click();
  const headUid = live().joints[0].uid;
  checks.noJointRingBeforeSelection =
    !$('#transformGizmo .bone-joint-selection-ring') && $('#transformGizmo').hasAttribute('hidden');
  clickJoint(live().joints[0]);
  checks.selectsBallJoint = state.boneEditJointUid === headUid && !$('#transformGizmo').hasAttribute('hidden');
  const ringElement = $('#transformGizmo .bone-joint-selection-ring'),
    ringStyle = getComputedStyle(ringElement);
  checks.selectedJointHasPassiveThemeRing =
    ringStyle.strokeWidth === '3px' &&
    ringStyle.pointerEvents === 'none' &&
    ringStyle.vectorEffect === 'non-scaling-stroke' &&
    ringStyle.fill === 'none' &&
    !ringElement.closest('.gizmo-control');
  const themeProbe = document.createElement('span');
  themeProbe.style.color = 'var(--accent)';
  document.body.append(themeProbe);
  checks.jointRingUsesThemeAccent = ringStyle.stroke === getComputedStyle(themeProbe).color;
  themeProbe.remove();
  const initialRingPath = ringElement.getAttribute('d');
  await wait(20);
  checks.jointHasPositionAndRotationWithoutScale =
    $('#inspector').querySelectorAll('[data-bone-vector="position"]').length === 3 &&
    $('#inspector').querySelectorAll('[data-bone-vector="rotation"]').length === 3 &&
    !$('#inspector [data-bone-vector="scale"]') &&
    [...$('#inspector').querySelectorAll('[data-bone-vector]')].every((input) =>
      input.classList.contains('numeric-control')
    );
  const { numericKind } = await import('./screen/number-input/policy.js');
  checks.jointFieldsUseStandardDistanceAndAngleSnapping =
    numericKind($('#inspector [data-bone-vector="position"]')) === 'distance' &&
    numericKind($('#inspector [data-bone-vector="rotation"]')) === 'angle';
  const originalHead = [...live().joints[0].position],
    originalTail = [...live().joints[1].position];
  const positionInput = $('#inspector [data-bone-vector="position"][data-axis="0"]');
  positionInput.focus();
  positionInput.value = String(originalHead[0] + 2);
  positionInput.dispatchEvent(new Event('input', { bubbles: true }));
  positionInput.blur();
  checks.jointPositionPropertyEditsOneJoint =
    live().joints[0].position[0] === originalHead[0] + 2 && close(live().joints[1].position, originalTail);
  checks.jointRingMovesWithJoint =
    $('#transformGizmo .bone-joint-selection-ring').getAttribute('d') !== initialRingPath;
  key('z', { ctrlKey: true });
  await wait(30);
  checks.jointPositionPropertyUndo = close(live().joints[0].position, originalHead);
  const beforeRotationHistory = state.history.length;
  const rotationInput = $('#inspector [data-bone-vector="rotation"][data-axis="2"]');
  rotationInput.focus();
  rotationInput.value = '9';
  rotationInput.dispatchEvent(new Event('input', { bubbles: true }));
  rotationInput.value = '90';
  rotationInput.dispatchEvent(new Event('input', { bubbles: true }));
  rotationInput.blur();
  checks.jointRotationPropertyMovesDescendants =
    close(live().joints[0].position, originalHead) &&
    close(live().joints[1].position, [-7.801178, -1, 0]) &&
    close(live().joints[1].rotation, [0, 0, 90]);
  checks.jointRotationTypingIsOneUndo = state.history.length === beforeRotationHistory + 1;
  key('z', { ctrlKey: true });
  await wait(30);
  checks.jointRotationPropertyUndoRestoresTree =
    close(live().joints[1].position, originalTail) &&
    close(live().joints[0].rotation, [0, 0, 0]) &&
    close(live().joints[1].rotation, [0, 0, 0]);
  checks.jointUsesStandardMoveHandles =
    $('#transformGizmo').querySelectorAll('.cone-face').length === 36 &&
    $('#transformGizmo').querySelectorAll('[data-kind="plane"]').length === 3 &&
    $('#transformGizmo').querySelectorAll('.center-cube-face').length === 6 &&
    !$('.bone-editor-overlay');
  const headBeforePlane = [...live().joints[0].position],
    headWorldBeforePlane = boneWorldPoint(live(), headBeforePlane, state.project);
  const plane = $('#transformGizmo [data-kind="plane"][data-axes="0,1"]');
  const corners = plane.dataset.hitPoints
    .split('|')[0]
    .split(';')
    .map((point) => point.split(',').map(Number));
  const canvasRect = canvas.getBoundingClientRect();
  const planePoint = {
    clientX: canvasRect.left + corners.reduce((sum, point) => sum + point[0], 0) / corners.length,
    clientY: canvasRect.top + corners.reduce((sum, point) => sum + point[1], 0) / corners.length
  };
  const planeAxes = state.gizmoAxes.map((handle) => [...handle.vector]);
  pointer('pointerdown', planePoint, plane);
  pointer('pointermove', { clientX: planePoint.clientX + 35, clientY: planePoint.clientY - 35 }, document, {
    buttons: 1
  });
  const activePlane = $('#transformGizmo .gizmo-control.active');
  const planeDelta = boneWorldPoint(live(), live().joints[0].position, state.project).map(
    (value, i) => value - headWorldBeforePlane[i]
  );
  const activeAxes = activePlane?.dataset.axes?.split(',').map(Number) || [];
  const excluded = [0, 1, 2].find((axis) => !activeAxes.includes(axis));
  checks.standardPlaneMoveConstrainsJoint =
    activePlane?.dataset.kind === 'plane' &&
    Math.hypot(...planeDelta) > 0.1 &&
    Math.abs(planeDelta.reduce((sum, value, i) => sum + value * planeAxes[excluded][i], 0)) < 1e-6;
  pointer('pointerup', planePoint, document);
  key('z', { ctrlKey: true });
  await wait(30);
  checks.planeMoveUndoRestoresJoint = close(live().joints[0].position, headBeforePlane);
  const addBranch = async () => {
    const rect = canvas.getBoundingClientRect();
    const point = { clientX: rect.right - 24, clientY: rect.top + 35 };
    canvas.dispatchEvent(new MouseEvent('contextmenu', { ...point, button: 2, bubbles: true, cancelable: true }));
    checks.rightClickCreatesWithoutMenu = $('#contextMenu').hidden;
    await wait(15);
    return live().joints.at(-1);
  };
  const created = await addBranch(),
    createdUid = created.uid;
  checks.branchStaysInSameElement =
    state.project.elements.length === 4 && live().joints.length === 3 && created.parentUid === headUid;
  const initialWorld = boneWorldPoint(live(), created.position, state.project),
    origin = boneWorldPoint(live(), live().joints[0].position, state.project);
  checks.axisSnapCyclesWorldParentLocal = true;
  for (const space of ['world', 'parent', 'local']) {
    key('x');
    checks.axisSnapCyclesWorldParentLocal &&= close(
      boneWorldPoint(live(), live().joints.at(-1).position, state.project),
      projectBoneAxis(initialWorld, origin, boneAxis(live(), state.project, 0, space))
    );
  }
  const snapped = [...live().joints.at(-1).position];
  key('q');
  key('y');
  checks.otherActionCancelsImmediateSnap = close(live().joints.at(-1).position, snapped);
  clickJoint(live().joints[0]);
  await addBranch();
  checks.multiforkSharesOneJoint =
    live().joints.filter((node) => node.parentUid === headUid).length === 3 && live().joints.length === 4;
  checks.nodeCountUpdatesWithBranches = $('#inspector [data-bone-node-count]').textContent === '4';
  const movable = live().joints.at(-1),
    beforeMove = [...movable.position],
    point = position(movable);
  clickJoint(movable);
  pointer('pointerdown', point);
  pointer('pointermove', { clientX: point.clientX - 35, clientY: point.clientY + 25 }, document, { buttons: 1 });
  pointer('pointerup', { clientX: point.clientX - 35, clientY: point.clientY + 25 }, document);
  checks.movesOnlySelectedJoint =
    !close(live().joints.at(-1).position, beforeMove) &&
    close(live().joints.find((node) => node.uid === createdUid).position, snapped);
  key('z', { ctrlKey: true });
  await wait(60);
  checks.undoRestoresJointMove = close(live().joints.at(-1).position, beforeMove);
  checks.undoRetainsValidEditSession = state.boneEditOwnerUid === bone.uid;
  const undoDepth = state.history.length,
    cancelStart = position(live().joints.at(-1));
  pointer('pointerdown', cancelStart);
  pointer('pointermove', { clientX: cancelStart.clientX - 30, clientY: cancelStart.clientY + 20 }, document, {
    buttons: 1
  });
  pointer('pointercancel', cancelStart, document);
  checks.cancelRestoresJointWithoutUndoEntry =
    close(live().joints.at(-1).position, beforeMove) && state.history.length === undoDepth;
  const saved = new CubeBricksProject(JSON.parse(state.project.serialize()));
  checks.branchTreeRoundTrips = JSON.stringify(saved.getNode(bone.uid).joints) === JSON.stringify(live().joints);
  const savedTree = JSON.stringify(live().joints);
  key('z', { ctrlKey: true });
  await wait(30);
  checks.undoRemovesOnlyLastBranch = live().joints.length === 3 && live().joints[0].uid === headUid;
  key('z', { ctrlKey: true, shiftKey: true });
  await wait(30);
  checks.redoRestoresExactBranchTree = JSON.stringify(live().joints) === savedTree;
  clickJoint(live().joints[0]);
  $('.tool[data-tool="rotate"]').click();
  checks.jointUsesStandardRotationHandles =
    $('#transformGizmo').querySelectorAll('[data-kind="rotate"]').length === 3 &&
    Boolean($('#transformGizmo [data-kind="rotate-view"] .rotation-sphere'));
  const beforeRotate = JSON.stringify(live().joints),
    beforeRotateUndo = state.history.length;
  const rotateHandle = $('#transformGizmo [data-kind="rotate-view"]');
  const screenPoint = rotateHandle.dataset.hitPoints.split('|')[0].split(';')[0].split(',').map(Number);
  const rotateRect = canvas.getBoundingClientRect(),
    rotateCenter = { ...state.gizmoCenter };
  const rotateStart = { clientX: rotateRect.left + screenPoint[0], clientY: rotateRect.top + screenPoint[1] };
  pointer('pointerdown', rotateStart, rotateHandle);
  const rotateEnd = {
    clientX: rotateRect.left + rotateCenter.x - (screenPoint[1] - rotateCenter.y),
    clientY: rotateRect.top + rotateCenter.y + (screenPoint[0] - rotateCenter.x)
  };
  pointer('pointermove', rotateEnd, document, { buttons: 1 });
  if (inputErrors.length) console.log('Input errors', inputErrors);
  checks.rotationUpdatesBeforeRelease = JSON.stringify(live().joints) !== beforeRotate;
  const previewRotatedTree = JSON.stringify(live().joints);
  pointer('pointerup', rotateEnd, document);
  checks.rotationReleaseMatchesPreview = JSON.stringify(live().joints) === previewRotatedTree;
  checks.rotationCreatesOneUndo = state.history.length === beforeRotateUndo + 1;
  key('z', { ctrlKey: true });
  await wait(30);
  checks.rotationUndoRestoresExactTree = JSON.stringify(live().joints) === beforeRotate;
  const cancelRotationHistory = state.history.length;
  pointer('pointerdown', rotateStart, $('#transformGizmo [data-kind="rotate-view"]'));
  pointer('pointermove', rotateEnd, document, { buttons: 1 });
  pointer('pointercancel', rotateEnd, document);
  checks.cancelRotationRestoresWholeTreeWithoutUndo =
    JSON.stringify(live().joints) === beforeRotate && state.history.length === cancelRotationHistory;
  checks.ringRemainsWhenMoveToolIsInactive = Boolean($('#transformGizmo .bone-joint-selection-ring'));
  const deleteTarget = live().joints.at(-1),
    deletePoint = position(deleteTarget),
    beforeDelete = JSON.stringify(live().joints);
  canvas.dispatchEvent(new MouseEvent('contextmenu', { ...deletePoint, button: 2, bubbles: true, cancelable: true }));
  checks.jointRightClickOffersDelete =
    !$('#contextMenu').hidden && $('#contextMenu').querySelectorAll('button').length === 1;
  $('#contextMenu button').click();
  checks.jointMenuDeletesOneJoint =
    live().joints.length === JSON.parse(beforeDelete).length - 1 &&
    !live().joints.some((j) => j.uid === deleteTarget.uid);
  key('z', { ctrlKey: true });
  await wait(30);
  checks.jointDeletionUndo = JSON.stringify(live().joints) === beforeDelete;
  const emptyRect = canvas.getBoundingClientRect();
  canvas.dispatchEvent(
    new MouseEvent('dblclick', {
      clientX: emptyRect.right - 15,
      clientY: emptyRect.bottom - 15,
      button: 0,
      bubbles: true,
      cancelable: true
    })
  );
  checks.doubleClickBackgroundExits = !state.boneEditOwnerUid;
  checks.exitRestoresNormalRendering =
    !state.boneEditOwnerUid &&
    renderer.lastCameraInput.lockedDefaultAlpha === state.lockedDefaultAlpha &&
    !renderer.lastLockedUids.has(cube.uid);
  checks.exitingEditorRemovesJointRing = !$('#transformGizmo .bone-joint-selection-ring');
  checks.exitReleasesFadeBuffers = !renderer.ghostBoneRenderer.buffers.size;
  const createButtons = [...document.querySelectorAll('.outliner-create-actions button')].map(
    (button) => button.dataset.action
  );
  checks.newBoneButtonBetweenLocatorAndGroup =
    createButtons.indexOf('addBone') === createButtons.indexOf('addLocator') + 1 &&
    createButtons.indexOf('addGroup') === createButtons.indexOf('addBone') + 1;
  document.querySelector('.outliner-item[data-uid="bone-parent"]').click();
  $('[data-action="addBone"]').click();
  const createdBoneUid = state.selectedUid,
    createdBone = state.project.getNode(createdBoneUid);
  checks.newBoneButtonCreatesEditableChild =
    createdBone?.type === 'bone' &&
    !createdBone.locked &&
    state.project.getParentGroup(createdBoneUid)?.uid === 'bone-parent';
  state.outlinerDetailed = true;
  $('.mode-tab[data-mode="edit"]').click();
  const boneRow = () => document.querySelector('.outliner-item[data-uid="' + createdBoneUid + '"]');
  checks.boneUsesStandardOutlinerControls =
    Boolean(boneRow().querySelector('.outliner-name-slot')) &&
    boneRow().querySelectorAll('[data-node-toggle]').length >= 3;
  boneRow().querySelector('[data-node-toggle="locked"]').click();
  checks.boneLockDisablesJointEditing = createdBone.locked && $('#inspector .bone-edit-toggle').disabled;
  boneRow().querySelector('[data-node-toggle="locked"]').click();
  checks.boneUnlockRestoresJointEditing = !createdBone.locked && !$('#inspector .bone-edit-toggle').disabled;
  boneRow().querySelector('[data-node-toggle="visible"]').click();
  checks.boneVisibilityButtonWorks = !createdBone.visible;
  boneRow().querySelector('[data-node-toggle="visible"]').click();
  document.querySelector('.outliner-item[data-uid="background"]').click();
  boneRow().dispatchEvent(
    new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 1100, clientY: 300 })
  );
  checks.boneRowHasStandardContextMenu =
    state.selectedUid === createdBoneUid &&
    !$('#contextMenu').hidden &&
    $('#contextMenu').querySelectorAll('button').length >= 7;
  document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
  key('d', { ctrlKey: true });
  await wait(30);
  const duplicatedBone = state.project.getNode(state.selectedUid);
  checks.boneShortcutDuplicateKeepsTypeAndIndependentJoints =
    duplicatedBone?.type === 'bone' &&
    duplicatedBone.uid !== createdBoneUid &&
    duplicatedBone.joints.every((node) => !createdBone.joints.some((source) => source.uid === node.uid));
  async function dragOutliner(uid, destination) {
    const row = document.querySelector('.outliner-item[data-uid="' + uid + '"]'),
      from = row.getBoundingClientRect();
    pointer('pointerdown', { clientX: from.left + 90, clientY: from.top + from.height / 2 }, row);
    pointer('pointermove', destination, document, { buttons: 1 });
    pointer('pointerup', destination, document);
    await wait(20);
  }
  const rootTail = $('#outliner .outliner-root-tail').getBoundingClientRect();
  await dragOutliner(duplicatedBone.uid, { clientX: rootTail.right - 20, clientY: rootTail.top + 15 });
  checks.boneOutlinerDragMovesToRoot = !state.project.getParentGroup(duplicatedBone.uid);
  const groupRect = document.querySelector('.outliner-item[data-uid="bone-parent"]').getBoundingClientRect();
  await dragOutliner(duplicatedBone.uid, { clientX: groupRect.left + 110, clientY: groupRect.bottom - 3 });
  checks.boneOutlinerDragMovesInsideGroup = state.project.getParentGroup(duplicatedBone.uid)?.uid === 'bone-parent';
  key('z', { ctrlKey: true });
  await wait(30);
  key('z', { ctrlKey: true });
  await wait(30);

  key('z', { ctrlKey: true });
  await wait(30);
  document.querySelector('.outliner-item[data-uid="background"]').click();
  document
    .querySelector('.outliner-item[data-uid="' + createdBoneUid + '"]')
    .dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
  checks.boneOutlinerSupportsMultiSelection =
    state.selectedUids.size === 2 && state.selectedUids.has(createdBoneUid) && state.selectedUids.has('background');
  document.querySelector('.outliner-item[data-uid="' + createdBoneUid + '"]').click();
  $('#inspector .bone-edit-toggle').click();
  for (let i = 0; i < 2; i++) {
    const node = state.project.getNode(createdBoneUid).joints[0];
    const point = renderer.projectPoint(
        boneWorldPoint(state.project.getNode(createdBoneUid), node.position, state.project)
      ),
      rect = canvas.getBoundingClientRect();
    canvas.dispatchEvent(
      new MouseEvent('contextmenu', {
        clientX: rect.left + point.x,
        clientY: rect.top + point.y,
        button: 2,
        bubbles: true,
        cancelable: true
      })
    );
    $('#contextMenu button').click();
  }
  checks.deletingLastJointRemovesBoneAndExits = !state.project.getNode(createdBoneUid) && !state.boneEditOwnerUid;
  key('z', { ctrlKey: true });
  await wait(30);
  key('z', { ctrlKey: true });
  await wait(30);
  checks.undoRestoresBoneAfterLastJointDeletion = state.project.getNode(createdBoneUid)?.joints.length === 2;
  document.querySelector('.outliner-item[data-uid="' + bone.uid + '"]').click();
  $('#inspector .bone-edit-toggle').click();
  $('.mode-tab[data-mode="paint"]').click();
  checks.changingModeExitsBoneEditor = !state.boneEditOwnerUid;
  checks.variablesHiddenInPaint = $('#molangVariablesPanel').hidden && !$('[data-stack-panel="variables"]');
  $('.mode-tab[data-mode="animate"]').click();
  checks.variablesAvailableInAnimation =
    !$('#molangVariablesPanel').hidden && Boolean($('[data-stack-panel="variables"]'));
  $('[data-stack-panel="variables"]').click();
  $('.mode-tab[data-mode="edit"]').click();
  checks.savedVariablesTabDoesNotLeakIntoEdit =
    $('#molangVariablesPanel').hidden &&
    !$('[data-stack-panel="variables"]') &&
    !$('[data-panel="outliner"]').classList.contains('is-stack-inactive');
  $('.mode-tab[data-mode="animate"]').click();
  checks.animationRetainsVariablesTabChoice =
    !$('#molangVariablesPanel').hidden && !$('#molangVariablesPanel').classList.contains('is-stack-inactive');
  checks.noInputErrors = inputErrors.length === 0;
  checks.noGlErrors = renderer.gl.getError() === renderer.gl.NO_ERROR;
  return checks;
}

const directory = path.resolve(
  process.env.CUBEBRICKS_BONE_EDIT_PROFILE ||
    require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cubebricks-bone-edit-'))
);
if (
  path.dirname(directory) !== path.resolve(os.tmpdir()) ||
  !path.basename(directory).startsWith('cubebricks-bone-edit-')
)
  throw Error('Invalid test profile');
if (!process.versions.electron) {
  const env = { ...process.env, CUBEBRICKS_BONE_EDIT_PROFILE: directory };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = require('node:child_process').spawn(require('electron'), ['--no-sandbox', __filename], {
    env,
    windowsHide: true,
    stdio: 'inherit'
  });
  child.once('error', (error) => {
    console.error(error);
    process.exitCode = 1;
  });
  child.once('exit', async (code) => {
    await fs.rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    process.exitCode = code ?? 1;
  });
} else {
  const { app, BrowserWindow } = require('electron');
  app.setPath('userData', directory);
  app.setPath('sessionData', directory);
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch('enable-unsafe-swiftshader');
  const timer = setTimeout(() => {
    console.error('Bone editor test timed out');
    app.exit(1);
  }, 40000);
  app
    .whenReady()
    .then(async () => {
      const window = new BrowserWindow({
        show: false,
        width: 1400,
        height: 900,
        webPreferences: { backgroundThrottling: false, offscreen: true }
      });
      await window.loadFile(path.resolve('src/index.html'));
      const checks = await window.webContents.executeJavaScript(`(${runChecks.toString()})()`);
      console.log(JSON.stringify(checks));
      clearTimeout(timer);
      app.exit(Object.values(checks).every(Boolean) ? 0 : 1);
    })
    .catch((error) => {
      clearTimeout(timer);
      console.error(error);
      app.exit(1);
    });
}
