import assert from 'node:assert/strict';
import { createProjectCoverController } from '../../../src/project/cover-controller.js';

const previousWindow = globalThis.window;
const calls = [],
  events = [];
globalThis.window = {
  cubeBricksDesktop: {
    saveProjectCover: async (payload) => {
      calls.push(payload);
      return true;
    }
  },
  dispatchEvent: (event) => events.push(event.type)
};
try {
  let resolveReady;
  const tab = {
    id: 'tab-a',
    journalId: 'journal-a',
    journalReady: new Promise((resolve) => {
      resolveReady = resolve;
    })
  };
  const tabs = { activeId: tab.id };
  let image = 'data:image/png;base64,first';
  const controller = createProjectCoverController({ projectTabsController: tabs, captureProjectCover: () => image });
  const saving = controller.flush(tab);
  tabs.activeId = 'tab-b';
  controller.schedule(tab, 0);
  image = 'data:image/png;base64,other-project';
  resolveReady();
  await saving;
  assert.equal(calls.length, 1, 'a late inactive journal update cannot cancel the departing tab cover');
  assert.equal(
    calls[0].dataUrl,
    'data:image/png;base64,first',
    'queued cover belongs to the captured project, not the newly active one'
  );
  assert.equal(events.length, 1);
  tabs.activeId = tab.id;
  image = null;
  await controller.flush(tab);
  assert.equal(calls.length, 1, 'an unavailable capture does not delete an existing cache image');
  window.cubeBricksDesktop.saveProjectCover = async () => false;
  image = 'data:image/png;base64,new';
  await controller.flush(tab);
  assert.equal(events.length, 1, 'unsaved covers do not trigger a misleading home refresh');
  window.cubeBricksDesktop.saveProjectCover = async (payload) => {
    calls.push(payload);
    return true;
  };
  const prior = calls.length;
  controller.schedule(tab, 0);
  controller.forget(tab);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(calls.length, prior, 'a disposed tab cancels its cover timer');
  tab.journalDisposed = true;
  controller.schedule(tab, 0);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(calls.length, prior, 'a late journal callback cannot revive cover work for a closed tab');
  console.log('Project covers: switch races, inactive updates, empty captures and failed saves passed.');
} finally {
  globalThis.window = previousWindow;
}
