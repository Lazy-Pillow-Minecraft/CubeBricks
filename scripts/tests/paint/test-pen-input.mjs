import assert from 'node:assert/strict';
import { bindPenContextMenu } from '../../../src/screen/viewport/pen-context-menu.js';

const handlers = new Map();
const eventRoot = {
  addEventListener: (type, handler) => handlers.set(type, handler),
  removeEventListener: (type, handler) => {
    if (handlers.get(type) === handler) handlers.delete(type);
  }
};
const viewport = {};
const scene = {
  closest: (selector) => (selector === '#sceneCanvas, #transformGizmo' ? { closest: () => viewport } : null)
};
const gizmo = {
  closest(selector) {
    if (selector === '#viewport') return viewport;
    return selector.includes('#transformGizmo') ? this : null;
  }
};
const texture = { closest: (selector) => (selector === '#texturePreview' ? texture : null) };
const panel = { closest: () => null };
const state = { mode: 'paint' };
let stamp = 0;
const dispose = bindPenContextMenu({ state, eventRoot, now: () => stamp });
function emit(type, target, properties = {}) {
  const event = {
    type,
    target,
    pointerType: 'pen',
    pointerId: 7,
    button: type === 'contextmenu' ? 2 : 0,
    clientX: 100,
    clientY: 100,
    preventDefault() {
      this.prevented = true;
    },
    stopImmediatePropagation() {
      this.stopped = true;
    },
    ...properties
  };
  handlers.get(type)?.(event);
  return event;
}
for (const target of [scene, texture]) {
  for (const ending of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    emit('pointerdown', target);
    assert.equal(emit('contextmenu', target).stopped, true, 'a long hold cannot open a menu during contact');
    assert.equal(emit('contextmenu', panel).stopped, undefined, 'side-panel menus are unaffected');
    assert.equal(emit('contextmenu', target, { pointerType: '', button: 0 }).stopped, undefined, 'keyboard menu');
    emit('pointerup', target, { pointerId: 99 });
    assert.equal(emit('contextmenu', target).stopped, true, 'another contact cannot end the pen gesture');
    emit(ending, target);
    stamp += 30;
    assert.equal(
      emit('contextmenu', target, { pointerType: '', pointerId: undefined }).stopped,
      true,
      'legacy mouse contextmenu immediately after the pen ends is also suppressed'
    );
    stamp += 400;
    assert.equal(emit('contextmenu', target).stopped, undefined, 'suppression is bounded to this gesture');
  }
  for (const pointerType of ['pen', 'mouse']) {
    emit('pointerdown', target);
    emit('pointerup', target);
    emit('pointerdown', target, { pointerType, button: 2 });
    emit('pointerup', target, { pointerType, button: 2 });
    assert.equal(emit('contextmenu', target, { pointerType }).stopped, undefined, 'a fresh secondary press works');
  }
  emit('pointerdown', target, { pointerType: 'mouse' });
  assert.equal(emit('contextmenu', target, { pointerType: 'mouse' }).stopped, undefined, 'ordinary mouse input');
  emit('pointerdown', target);
  emit('blur', target);
  assert.equal(emit('contextmenu', target).stopped, undefined, 'blur releases gesture state');
  state.mode = 'edit';
  emit('pointerdown', target);
  assert.equal(emit('contextmenu', target).stopped, undefined, 'editing mode retains normal menus');
  state.mode = 'paint';
}
state.mode = 'edit';
emit('pointerdown', gizmo);
assert.equal(emit('contextmenu', gizmo).stopped, true, 'holding the pen on a transform handle cannot open a menu');
emit('pointerup', scene);
assert.equal(emit('contextmenu', scene).stopped, true, 'a hold menu can arrive on the canvas after capture ends');
emit('pointerdown', gizmo, { button: 2 });
assert.equal(emit('contextmenu', gizmo).stopped, undefined, 'an intentional pen right click on a handle still works');
dispose();
assert.equal(handlers.size, 0, 'the binding can release every listener');
console.log(
  'Pen input: long holds, delayed menus, cancellation, pointer ownership and intentional right clicks passed.'
);
