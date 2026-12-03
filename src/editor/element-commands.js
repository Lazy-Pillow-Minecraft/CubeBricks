import {
  Cube,
  Shape,
  Locator,
  BoneElement,
  NodeElement,
  BezierElement,
  Group,
  allocateGroupName,
  refreshAutomaticNodeName
} from '../model.js';
import { supportsBones } from '../common/core/bone-display.js';
import { shapeRegistry } from '../shapes/builtins.js';
import { formatRules } from '../common/core/format-constraints.js';
import { dissolveGroupInPlace } from './group-dissolve.js';

export function createElementCommands({
  state,
  selectedNodeUids,
  topLevelSelectedUids,
  snapshot,
  markDirty,
  renderAll,
  toast,
  captureOutlinerRowPositions,
  animateOutlinerReorder,
  inspectorController,
  getDefaultCubeColor = () => null
}) {
  function nodeContainer(uidValue) {
    const parent = state.project.getParentGroup(uidValue);
    return { parent, items: parent ? parent.children : state.project.outliner };
  }

  function insertNewNodeUid(uidValue, { afterSelection = false } = {}) {
    const selectedIds = selectedNodeUids();
    const reference = state.project.getNode(state.selectedUid);
    if (!reference) {
      state.project.outliner.push(uidValue);
      state.project.invalidateHierarchyIndex();
      refreshAutomaticNodeName(state.project, state.project.getNode(uidValue));
      return;
    }
    // A single selected group is an insertion target. In a multi-selection it is
    // treated like any other row, so creation follows the last selected row.
    if (!afterSelection && selectedIds.length === 1 && reference.type === 'group') {
      reference.children.push(uidValue);
      state.collapsedGroups.delete(reference.uid);
      state.project.invalidateHierarchyIndex();
      refreshAutomaticNodeName(state.project, state.project.getNode(uidValue));
      return;
    }
    const { items } = nodeContainer(reference.uid);
    const index = items.indexOf(reference.uid);
    items.splice(index < 0 ? items.length : index + 1, 0, uidValue);
    state.project.invalidateHierarchyIndex();
    refreshAutomaticNodeName(state.project, state.project.getNode(uidValue));
  }

  function selectCreatedNode(uidValue) {
    state.selectedUid = uidValue;
    state.selectedUids = new Set([uidValue]);
    state.selectionAnchorUid = uidValue;
    state.selectedCurveNodeIndex = null;
  }

  function alignNewNodeWithParent(uidValue) {
    const node = state.project.getNode(uidValue);
    const parent = state.project.getParentGroup(uidValue);
    if (!node || !parent) return;
    const anchor = parent.pivot;
    const pivot = node.pivot || node.origin || node.position;
    if (!pivot) return;
    const delta = anchor.map((value, axis) => value - pivot[axis]);
    if (node.type === 'cube') node.position = node.position.map((value, axis) => value + delta[axis]);
    if (node.origin) node.origin = node.origin.map((value, axis) => value + delta[axis]);
    if (node.position && node.type !== 'cube') node.position = node.position.map((value, axis) => value + delta[axis]);
    if (node.pivot) node.pivot = [...anchor];
  }

  function addCube() {
    if (state.mode === 'paint' || state.mode === 'animate') return;
    snapshot('core.cube.create');
    const cube = new Cube({
      position: [-1, 0, -1],
      size: [2, 2, 2],
      pivot: [0, 0, 0],
      uvMode: state.project.uvMode,
      color: getDefaultCubeColor()
    });
    state.project.elements.push(cube);
    insertNewNodeUid(cube.uid);
    alignNewNodeWithParent(cube.uid);
    selectCreatedNode(cube.uid);
    markDirty();
    renderAll();
    toast('已新增 Cube');
  }

  function addShape(shapeType = 'polygon_prism') {
    if (state.mode === 'paint' || state.mode === 'animate') return;
    const definition = shapeRegistry.get(shapeType);
    if (!definition || ['bezier2d', 'bezier3d'].includes(shapeType)) return;
    if (!definition.supportsFormat(formatRules(state.project))) return toast('当前模型格式暂不支持此 Shape');
    snapshot('core.shape.create');
    const type = shapeType;
    const shape = new Shape({
      type,
      shapeType: type,
      origin: [0, 2, 0],
      pivot: [0, 2, 0],
      uvMode: state.project.uvMode
    });
    state.project.elements.push(shape);
    insertNewNodeUid(shape.uid);
    alignNewNodeWithParent(shape.uid);
    selectCreatedNode(shape.uid);
    const label = definition.label;
    markDirty();
    renderAll();
    toast(`已新增${label} Shape`);
  }

  function addLocator() {
    if (state.mode === 'paint' || state.mode === 'animate') return;
    snapshot('core.locator.create');
    const locator = new Locator({ position: [0, 4, 0] });
    state.project.elements.push(locator);
    insertNewNodeUid(locator.uid);
    alignNewNodeWithParent(locator.uid);
    selectCreatedNode(locator.uid);
    markDirty();
    renderAll();
    toast('已新增 Locator');
  }

  function addBone() {
    if (state.mode !== 'edit' || !supportsBones(state.project)) return;
    snapshot('core.bone.create');
    const bone = new BoneElement();
    state.project.elements.push(bone);
    insertNewNodeUid(bone.uid);
    alignNewNodeWithParent(bone.uid);
    selectCreatedNode(bone.uid);
    markDirty();
    renderAll();
    toast('ui.bone-created');
  }

  function addBezierElement(dimension, variant = 'standard') {
    if (state.mode === 'paint' || state.mode === 'animate') return;
    snapshot('core.curve.create');
    const curve = new BezierElement(
      { origin: [0, 0, 0], rotation: dimension === 2 ? [-90, 0, 0] : [0, 0, 0], variant, uvMode: state.project.uvMode },
      dimension
    );
    state.project.elements.push(curve);
    insertNewNodeUid(curve.uid);
    alignNewNodeWithParent(curve.uid);
    selectCreatedNode(curve.uid);
    state.selectedCurveNodeIndex = null;
    markDirty();
    renderAll();
    toast(`已新增${dimension === 2 ? '二維' : '三維'}${variant === 'envelope' ? '包絡' : ''}貝塞爾元素`);
  }

  // The toolbar keeps its existing selection-aware behavior. Explicit commands
  // distinguish creating an empty sibling from wrapping even one selected row.
  function addGroup({ wrapSelection = selectedNodeUids().length > 1, afterSelection = false } = {}) {
    if (state.mode === 'paint' || state.mode === 'animate') return;
    const selectedIds = topLevelSelectedUids().filter((uidValue) => state.project.getNode(uidValue));
    if (wrapSelection && !selectedIds.length) return;
    const previousRowPositions = captureOutlinerRowPositions();
    snapshot(wrapSelection ? 'core.group.group' : 'core.group.create');
    const group = new Group({
      name: allocateGroupName(state.project),
      unnamed: true,
      children: [],
      uvMode: state.project.uvMode
    });
    state.project.groups.push(group);
    state.project.invalidateHierarchyIndex();
    if (wrapSelection) {
      const sourceContainers = selectedIds.map((uidValue) => nodeContainer(uidValue));
      const sharedContainer = sourceContainers.every((container) => container.items === sourceContainers[0].items)
        ? sourceContainers[0]
        : null;
      // When every selected row is already in the same directory, keep the new
      // group exactly where those rows lived. This makes grouping an in-place
      // wrap instead of unexpectedly sending the selection to the directory end.
      const sharedInsertionIndex = sharedContainer
        ? Math.min(
            ...selectedIds.map((uidValue) => sharedContainer.items.indexOf(uidValue)).filter((index) => index >= 0)
          )
        : -1;
      const chains = selectedIds.map((uidValue) => state.project.getGroupChain(uidValue));
      let commonParent = null;
      const shortest = Math.min(...chains.map((chain) => chain.length));
      for (let index = 0; index < shortest; index++) {
        const candidate = chains[0][index];
        if (chains.every((chain) => chain[index]?.uid === candidate.uid)) commonParent = candidate;
        else break;
      }
      const order = new Map(
        (state.outlinerRows || []).filter((row) => row.node?.uid).map((row, index) => [row.node.uid, index])
      );
      selectedIds.sort((left, right) => (order.get(left) ?? Infinity) - (order.get(right) ?? Infinity));
      for (const uidValue of selectedIds) {
        const { items } = nodeContainer(uidValue);
        const index = items.indexOf(uidValue);
        if (index >= 0) items.splice(index, 1);
      }
      group.children.push(...selectedIds);
      if (sharedContainer && sharedInsertionIndex >= 0) {
        sharedContainer.items.splice(sharedInsertionIndex, 0, group.uid);
      } else {
        (commonParent ? commonParent.children : state.project.outliner).push(group.uid);
      }
      state.collapsedGroups.delete(group.uid);
    } else {
      insertNewNodeUid(group.uid, { afterSelection });
    }
    state.project.invalidateHierarchyIndex();
    alignNewNodeWithParent(group.uid);
    group.children.forEach((childUid) => refreshAutomaticNodeName(state.project, state.project.getNode(childUid)));
    selectCreatedNode(group.uid);
    markDirty();
    renderAll();
    animateOutlinerReorder(previousRowPositions);
    toast('已新增組');
  }

  function addEmptyGroup() {
    return addGroup({ wrapSelection: false, afterSelection: true });
  }

  function groupSelected() {
    return addGroup({ wrapSelection: true });
  }

  function dissolveGroup(uidValue = state.selectedUid, { compensateRotation = true } = {}) {
    if (state.mode !== 'edit' || state.project.getNode(uidValue)?.type !== 'group') return false;
    const previousRowPositions = captureOutlinerRowPositions();
    if (compensateRotation) snapshot('core.group.dissolve');
    else snapshot('core.group.dissolve_no_rotation');
    const result = dissolveGroupInPlace(state.project, uidValue, { compensateRotation });
    if (!result) return false;
    state.collapsedGroups.delete(uidValue);
    state.selectedUids = new Set(result.children);
    state.selectedUid = result.children.at(-1) || result.parentUid;
    if (!result.children.length && result.parentUid) state.selectedUids.add(result.parentUid);
    state.selectionAnchorUid = state.selectedUid;
    state.selectedGenerated = null;
    state.selectedCurveNodeIndex = null;
    state.selectedModifierUid = null;
    state.selectedModifierNodeUid = null;
    state.selectedUvFaces = new Set();
    markDirty();
    renderAll();
    animateOutlinerReorder(previousRowPositions);
    return true;
  }

  function deleteSelected(operationId = 'core.element.delete') {
    if (state.mode === 'paint' || state.mode === 'animate') return;
    const selectedIds = topLevelSelectedUids();
    if (!selectedIds.length) return;
    if (
      inspectorController.subdivisionSession &&
      selectedIds.some((uidValue) => state.project.getNode(uidValue)?.subdivisionOwnerUid)
    ) {
      return toast('細分 Cube 由 Shape 管理，不能單獨刪除');
    }
    snapshot(operationId);
    selectedIds.forEach((uidValue) => state.project.removeNode(uidValue));
    state.selectedUid = null;
    state.selectedUids = new Set();
    state.selectionAnchorUid = null;
    state.selectedCurveNodeIndex = null;
    markDirty();
    renderAll();
    toast(selectedIds.length > 1 ? `已刪除 ${selectedIds.length} 項` : '物件已刪除');
  }

  let elementClipboard = null;

  function captureSelectedElements() {
    const order = new Map(
      (state.outlinerRows || []).filter((row) => row.node?.uid).map((row, index) => [row.node.uid, index])
    );
    const roots = topLevelSelectedUids().sort(
      (left, right) => (order.get(left) ?? Infinity) - (order.get(right) ?? Infinity)
    );
    if (!roots.length) return null;
    const records = new Map();
    const visit = (uidValue) => {
      if (records.has(uidValue)) return;
      const node = state.project.getNode(uidValue);
      if (!node) return;
      records.set(uidValue, structuredClone(node));
      if (node.type === 'group') node.children.forEach(visit);
    };
    roots.forEach(visit);
    return { roots: [...roots], records: [...records.entries()] };
  }

  function copySelected({ notify = true } = {}) {
    const payload = captureSelectedElements();
    if (!payload) return false;
    elementClipboard = payload;
    if (notify) toast(payload.roots.length > 1 ? `已複製 ${payload.roots.length} 項` : '已複製選中項');
    return true;
  }

  function instantiateClipboard(payload) {
    if (!payload?.records?.length) return null;
    const instances = new Map();
    const reservedGroupNames = [];
    for (const [oldUid, source] of payload.records) {
      const data = structuredClone(source);
      delete data.uid;
      delete data.uuid;
      if (data.type === 'group') {
        data.name = allocateGroupName(state.project, data.unnamed ? 'group_1' : data.name || 'group', {
          duplicate: true,
          reservedNames: reservedGroupNames
        });
        reservedGroupNames.push(data.name);
      }
      let node;
      if (data.type === 'group') node = new Group({ ...data, children: [] });
      else if (
        data.type === 'shape' ||
        (shapeRegistry.has(data.shapeType || data.type) && !['bezier2d', 'bezier3d'].includes(data.type))
      )
        node = new Shape(data);
      else if (data.type === 'locator') node = new Locator(data);
      else if (data.type === 'bone') {
        const jointUids = new Map(data.joints.map((joint) => [joint.uid, `joint_${crypto.randomUUID()}`]));
        node = new BoneElement({
          ...data,
          joints: data.joints.map((joint) => ({
            ...joint,
            uid: jointUids.get(joint.uid),
            parentUid: jointUids.get(joint.parentUid) || null
          }))
        });
      } else if (data.type === 'node') node = new NodeElement(data);
      else if (data.type === 'bezier2d') node = new BezierElement(data, 2);
      else if (data.type === 'bezier3d') node = new BezierElement(data, 3);
      else node = new Cube(data);
      instances.set(oldUid, node);
    }
    for (const [oldUid, source] of payload.records) {
      const node = instances.get(oldUid);
      if (node?.type === 'group')
        node.children = (source.children || []).map((childUid) => instances.get(childUid)?.uid).filter(Boolean);
    }
    return {
      nodes: [...instances.values()],
      roots: payload.roots.map((uidValue) => instances.get(uidValue)).filter(Boolean)
    };
  }

  function insertClonedRoots(cloned, sourceRootUids = null) {
    const roots = cloned.roots.map((node) => node.uid);
    if (sourceRootUids?.length) {
      sourceRootUids.forEach((sourceUid, index) => {
        const { items } = nodeContainer(sourceUid);
        const sourceIndex = items.indexOf(sourceUid);
        items.splice(sourceIndex < 0 ? items.length : sourceIndex + 1, 0, roots[index]);
      });
      return;
    }
    const selectedIds = selectedNodeUids();
    const reference = state.project.getNode(state.selectedUid);
    if (selectedIds.length === 1 && reference?.type === 'group') {
      reference.children.push(...roots);
      state.collapsedGroups.delete(reference.uid);
      return;
    }
    if (reference) {
      const { items } = nodeContainer(reference.uid);
      const index = items.indexOf(reference.uid);
      items.splice(index < 0 ? items.length : index + 1, 0, ...roots);
    } else state.project.outliner.push(...roots);
  }

  function pasteElements({ inPlace = false } = {}) {
    if (state.mode === 'paint' || state.mode === 'animate') return;
    const payload = inPlace ? captureSelectedElements() : elementClipboard;
    if (!payload) return toast(inPlace ? '沒有可複製的選中項' : '元素剪貼簿是空的');
    const cloned = instantiateClipboard(payload);
    if (!cloned?.roots.length) return;
    snapshot(inPlace ? 'core.element.duplicate' : 'core.element.paste');
    for (const node of cloned.nodes) {
      if (node.type === 'group') state.project.groups.push(node);
      else state.project.elements.push(node);
    }
    insertClonedRoots(cloned, inPlace ? payload.roots : null);
    state.project.invalidateHierarchyIndex();
    state.selectedUids = new Set(cloned.roots.map((node) => node.uid));
    state.selectedUid = cloned.roots.at(-1).uid;
    state.selectionAnchorUid = state.selectedUid;
    state.selectedCurveNodeIndex = null;
    markDirty();
    renderAll();
    toast(inPlace ? '已就地複製選中項' : '已貼上元素');
  }

  function cutSelected() {
    if (state.mode === 'paint' || state.mode === 'animate') return;
    if (!copySelected({ notify: false })) return;
    const count = elementClipboard.roots.length;
    deleteSelected('core.element.cut');
    toast(count > 1 ? `已剪切 ${count} 項` : '已剪切選中項');
  }

  return {
    nodeContainer,
    insertNewNodeUid,
    selectCreatedNode,
    addCube,
    addShape,
    addLocator,
    addBone,
    addBezierElement,
    addGroup,
    addEmptyGroup,
    groupSelected,
    dissolveGroup,
    deleteSelected,
    captureSelectedElements,
    copySelected,
    instantiateClipboard,
    insertClonedRoots,
    pasteElements,
    cutSelected
  };
}
