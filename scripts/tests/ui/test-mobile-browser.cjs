const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

if (!process.versions.electron) {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const result = spawnSync(require('electron'), ['--no-sandbox', __filename], {
    env,
    stdio: 'inherit',
    windowsHide: true,
    timeout: 45000
  });
  if (result.error) console.error(result.error);
  process.exit(result.status ?? 1);
}

const { app, BrowserWindow } = require('electron');
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('enable-unsafe-swiftshader');
const watchdog = setTimeout(() => {
  console.error('Mobile browser test timed out');
  app.exit(1);
}, 40000);

app
  .whenReady()
  .then(async () => {
    const window = new BrowserWindow({
      show: false,
      webPreferences: { offscreen: true, backgroundThrottling: false, partition: 'mobile-test' }
    });
    const page = window.webContents;
    page.on('console-message', (event) => {
      if (event.level === 'error') console.error(event.message);
    });
    const evaluate = (source) => page.executeJavaScript(source);
    const touch = (type, touchPoints) =>
      page.debugger.sendCommand('Input.dispatchTouchEvent', { type, touchPoints });
    const rect = (selector) =>
      evaluate(`document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().toJSON()`);
    const center = async (selector) => {
      const bounds = await rect(selector);
      return { x: Math.round(bounds.left + bounds.width / 2), y: Math.round(bounds.top + bounds.height / 2) };
    };
    const click = async (selector) => {
      const point = await center(selector);
      const hit = await evaluate(`document.elementFromPoint(${point.x}, ${point.y})?.closest(${JSON.stringify(selector)}) === document.querySelector(${JSON.stringify(selector)})`);
      if (!hit) throw Error(`Touch target blocked: ${selector} at ${JSON.stringify(point)} by ${await evaluate(`document.elementFromPoint(${point.x}, ${point.y})?.outerHTML.slice(0, 300)`)}`);
      await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
    };
    const drag = async (from, to, verifyPreview) => {
      await touch('touchStart', [{ ...from, id: 1 }]);
      await touch('touchMove', [{ ...to, id: 1 }]);
      if (verifyPreview) await verifyPreview();
      await touch('touchEnd', []);
    };
    const metrics = (width, height) =>
      page.debugger.sendCommand('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: true
      });
    const waitFor = async (condition) => {
      for (let retries = 0; retries < 100; retries++) {
        if (await evaluate(condition)) return;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      throw new Error(`Condition unavailable: ${condition}`);
    };
    const openProject = async () => {
      await evaluate(`document.querySelector('[data-home-format="bedrock_entity"]').click();
      document.querySelector('#newModelProjectForm').requestSubmit()`);
      await waitFor(`!document.body.classList.contains('project-home-active')`);
    };
    const collapsed = () =>
      evaluate(`document.querySelector('.dock-zone-left').classList.contains('is-zone-collapsed')`);
    const rotate = async (width, height, orientation) => {
      await metrics(width, height);
      await waitFor(`document.documentElement.dataset.mobile === '${orientation}'`);
    };

    await window.loadFile(path.resolve('src/index.html'), { query: { mobile: '1' } });
    page.debugger.attach('1.3');
    await page.debugger.sendCommand('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await rotate(412, 860, 'portrait');
    await waitFor(`!document.querySelector('#startupCover')`);
    assert.ok(Math.abs(await evaluate('visualViewport.scale') - 0.625) < 0.001);
    assert.match(
      await evaluate(`document.querySelector('meta[name="viewport"]').content`),
      /minimum-scale=0\.625, maximum-scale=0\.625/,
      'input focus must not change the page scale'
    );
    assert.deepEqual(
      await evaluate(`Array.from(document.querySelectorAll('[data-mobile-rotation]'), (field) => field.value)`),
      ['keep', 'keep']
    );
    assert.ok((await rect('.titlebar .brand')).left - (await rect('.titlebar')).left >= 20);
    assert.ok((await rect('.titlebar')).right - (await rect('.titlebar .main-menu')).right >= 20);
    assert.ok((await rect('#homeFormatList [data-home-format="bedrock_entity"]')).top >=
      (await rect('#homeFormatList [data-home-format="java_block_item"]')).bottom - 1);
    assert.ok((await rect('.home-start-above')).height > 0 && (await rect('.home-start-side')).height === 0);
    await openProject();
    const bottomDock = '[data-dock-zone="bottom"]';
    const leftDock = '[data-dock-zone="left"]';
    const rightDock = '[data-dock-zone="right"]';
    const toggle = async (dock) => {
      const selector = `[data-dock-zone-toggle="${dock}"]`;
      const expanded = await evaluate(`document.querySelector('${selector}').getAttribute('aria-expanded')`);
      await click(selector);
      await waitFor(`document.querySelector('${selector}').getAttribute('aria-expanded') !== '${expanded}'`);
    };
    assert.equal((await rect(bottomDock)).height, 0, 'the empty edit-mode bottom dock consumes no height');
    const workspace = await rect('.workspace');
    assert.ok((await rect(leftDock)).height >= workspace.height / 2 - 1, 'side docks use the freed bottom space');
    const textureHeading = '[data-panel="texture"] .panel-drag-handle';
    const textureTab = `${textureHeading} [data-stack-panel="texture"]`;
    assert.ok(await evaluate(`!!document.querySelector('${leftDock} [data-stack-panel="uvPreview"]')`), 'portrait side cards default to a stack');
    await drag(await center(textureTab), { x: Math.round(workspace.width / 2), y: Math.round(workspace.bottom - 20) }, async () => {
      await waitFor(`!!document.querySelector('.dock-drop-placeholder.is-zone-preview:not([hidden])')`);
    });
    await waitFor(`document.querySelector('[data-panel="texture"]').parentElement.dataset.dockZone === 'bottom'`);
    const rects =
      await evaluate(`Object.fromEntries(['.workspace', '.viewport-panel', '.dock-zone-left', '.dock-zone-right', '.dock-zone-bottom'].map((selector) => {
    const r = document.querySelector(selector).getBoundingClientRect();
    return [selector, [r.x, r.y, r.width, r.height]];
  }))`);
    const [x, y, width, height] = rects['.workspace'];
    for (const [selector, expected] of [
      ['.viewport-panel', [x, y, width, height / 2]],
      ['.dock-zone-left', [x, y + height / 2, width / 2, height / 4]],
      ['.dock-zone-right', [x + width / 2, y + height / 2, width / 2, height / 4]],
      ['.dock-zone-bottom', [x, y + height * 0.75, width, height / 4]]
    ])
      assert.ok(
        rects[selector].every((value, index) => Math.abs(value - expected[index]) < 2),
        JSON.stringify(rects)
      );
    assert.ok(Math.abs(width * 0.625 - 412) < 1, 'the scaled workspace fills the screen');
    await toggle('bottom');
    assert.equal((await rect(bottomDock)).height, 0, 'a manually hidden bottom dock consumes no height');
    await toggle('bottom');
    await toggle('left');
    assert.equal((await rect(rightDock)).width, width, 'right dock expands into the hidden left dock');
    await toggle('right');
    assert.ok((await rect('.viewport-panel')).height >= height * 0.75 - 1, 'viewport fills the vacated side row');
    await toggle('bottom');
    assert.equal((await rect('.viewport-panel')).height, height, 'viewport fills the workspace when all docks are hidden');
    await toggle('left');
    assert.equal((await rect(leftDock)).width, width, 'left dock expands into the hidden right dock');
    await toggle('right');
    await toggle('bottom');
    const mainHeight = (await rect('.viewport-panel')).height;
    const lowerHeight = (await rect(bottomDock)).height;
    const upper = await center('.mobile-dock-divider-upper');
    await drag(upper, { x: upper.x, y: upper.y - 30 });
    assert.ok((await rect('.viewport-panel')).height < mainHeight - 20, 'upper divider changes the viewport height');
    const lower = await center('.mobile-dock-divider-lower');
    await drag({ x: Math.round(lower.x * 1.32), y: lower.y }, { x: Math.round(lower.x * 1.32), y: lower.y - 30 });
    assert.ok((await rect(bottomDock)).height > lowerHeight + 20, 'lower divider changes the bottom dock height');
    const portraitHeights = await evaluate(`JSON.parse(localStorage.getItem('cubebricks.mobile.portrait-dividers.v1'))`);

    const scaleControl = '[data-theme-var="--ui-scale"]';
    const fullHeaderHeight = (await rect(textureHeading)).height;
    const fullButtonHeight = (await rect(`${textureHeading} .dock-collapse`)).height;
    const scale = (value) => evaluate(`{
      const slider = document.querySelector(${JSON.stringify(scaleControl)});
      slider.value = ${value}; slider.dispatchEvent(new Event('input', { bubbles: true }));
    }`);
    await scale(65);
    assert.ok((await rect(textureHeading)).height < fullHeaderHeight * 0.8, 'UI scale shrinks panel headers');
    assert.ok((await rect(`${textureHeading} .dock-collapse`)).height < fullButtonHeight * 0.8, 'UI scale shrinks buttons');
    await scale(100);
    await evaluate(`document.querySelector('[data-dock-zone-toggle="left"]').click()`);
    assert.equal(await collapsed(), true);
    await rotate(860, 412, 'landscape');
    assert.equal(await collapsed(), false);
    assert.equal(await evaluate(`document.body.dataset.editorMode`), 'edit');
    assert.equal((await rect(bottomDock)).height, 0, 'landscape uses its own empty bottom dock');
    const landscape = await rect('.workspace');
    const originalViewWidth = (await rect('.viewport-panel')).width;
    await toggle('right');
    assert.ok((await rect('.viewport-panel')).width > originalViewWidth + 50, 'landscape viewport expands horizontally');
    await toggle('right');
    await drag(await center(textureHeading), { x: Math.round(landscape.width / 2), y: Math.round(landscape.bottom - 20) });
    await waitFor(`document.querySelector('[data-panel="texture"]').parentElement.dataset.dockZone === 'bottom'`);
    await evaluate(`const selectMode = (direction, mode) => {
      const field = document.querySelector('[data-mobile-rotation="' + direction + '"]');
      field.value = mode;
      field.dispatchEvent(new Event('change', { bubbles: true }));
    };
    selectMode('portrait', 'paint'); selectMode('landscape', 'animate');`);
    await rotate(412, 860, 'portrait');
    assert.equal(await collapsed(), true);
    assert.equal(await evaluate(`document.body.dataset.editorMode`), 'paint');
    const canvasBounds = await rect('#sceneCanvas');
    const yaw = () => evaluate(`import('./editor/state.js').then(({ state }) => state.yaw)`);
    const beforeYaw = await yaw();
    const emptyPoint = { x: 35, y: Math.round(canvasBounds.top + canvasBounds.height * 0.6) };
    await drag(emptyPoint, { x: emptyPoint.x + 45, y: emptyPoint.y });
    assert.ok(Math.abs((await yaw()) - beforeYaw) > 0.2, 'a finger on empty space orbits in paint mode');
    await rotate(860, 412, 'landscape');
    assert.equal(await collapsed(), false);
    assert.equal(await evaluate(`document.body.dataset.editorMode`), 'animate');
    assert.ok(await evaluate(`document.querySelector('.viewport-panel').clientHeight >= document.querySelector('.workspace').clientHeight * .65`));

    await evaluate(`document.querySelector('.mode-tab[data-mode="edit"]').click()`);
    await click('[data-projection="orthographic"]');
    await waitFor(`document.querySelector('[data-projection="orthographic"]').classList.contains('active')`);
    await evaluate(`document.querySelector('[data-view-axis="x"][data-axis-sign="1"]').click()`);
    await click('[data-projection="perspective"]');
    await waitFor(`document.querySelector('[data-projection="perspective"]').classList.contains('active')`);
    await evaluate(`document.querySelector('[data-action="addCube"]').click()`);
    const axis = '#transformGizmo [data-kind="axis"][data-axis="1"] .gizmo-hit-point';
    const selectedCube = () => evaluate(`import('./editor/state.js').then(({state}) => {
      const cube = state.project.getNode(state.selectedUid); return cube ? { uid: cube.uid, position: cube.position } : null;
    })`);
    await waitFor(`!!document.querySelector(${JSON.stringify(axis)})`);
    let lastMoveStart;
    for (let attempt = 0; attempt < 2; attempt++) {
      const before = await selectedCube();
      lastMoveStart = before.position;
      const tip = await center(axis);
      const hit = await evaluate(`document.elementFromPoint(${tip.x}, ${tip.y})?.outerHTML.slice(0, 220)`);
      await drag(tip, { x: tip.x, y: tip.y + 24 }, async () => {
        assert.equal(await evaluate(`import('./editor/state.js').then(({state})=>state.dragging?.type)`), 'transform', `${JSON.stringify(tip)} hit ${hit}`);
      });
      const after = await selectedCube();
      assert.equal(after?.uid, before.uid, 'dragging the handle keeps the cube selected');
      assert.notDeepEqual(after?.position, before.position, 'each consecutive handle drag changes the cube position');
    }
    const canvas = await evaluate(
      `(() => { const r = document.querySelector('#sceneCanvas').getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`
    );
    const zoom = () => evaluate(`import('./editor/state.js').then(({ state }) => state.zoom)`);
    const beforeZoom = await zoom();
    const lastMoveEnd = (await selectedCube()).position;
    const tap = async (count) => {
      await touch('touchStart', Array.from({ length: count }, (_, index) => ({
        x: canvas.x + (index - 1) * 38, y: canvas.y - 32, id: index + 1
      })));
      await touch('touchEnd', []);
    };
    await tap(2);
    await waitFor(`import('./editor/state.js').then(({state}) => JSON.stringify(state.project.elements[0].position) === '${JSON.stringify(lastMoveStart)}')`);
    await tap(3);
    await waitFor(`import('./editor/state.js').then(({state}) => JSON.stringify(state.project.elements[0].position) === '${JSON.stringify(lastMoveEnd)}')`);
    assert.equal(await zoom(), beforeZoom, 'history taps do not change zoom');

    assert.equal(await evaluate(`document.querySelectorAll('.mobile-viewport-actions > button').length`), 1);
    assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('.mobile-modifier-keys button'), (button) => button.textContent)`), ['S', 'C', 'A']);
    const box = '.mobile-box-select';
    const shift = '.mobile-modifier-keys [aria-label="Shift"]';
    await click(box);
    await click(shift);
    const from = { x: canvas.x - 95, y: canvas.y - 55 };
    const to = { x: from.x + 42, y: from.y + 20 };
    await drag(from, to, async () => {
      assert.equal(await evaluate(`import('./editor/state.js').then(({state})=>state.dragging?.mode)`), 'add');
      assert.ok(await evaluate(`!document.querySelector('#selectionMarquee').hidden`));
    });
    await click(shift);
    await click(box);
    await drag(from, to, async () => {
      assert.ok(await evaluate(`document.querySelector('#selectionMarquee').hidden`));
    });
    await evaluate(`document.querySelector('[data-action="addCube"]').click()`);

    await touch('touchStart', [
      { x: canvas.x - 25, y: canvas.y, id: 1 },
      { x: canvas.x + 25, y: canvas.y, id: 2 }
    ]);
    await touch('touchMove', [
      { x: canvas.x - 55, y: canvas.y, id: 1 },
      { x: canvas.x + 55, y: canvas.y, id: 2 }
    ]);
    await touch('touchEnd', []);
    assert.ok((await zoom()) > beforeZoom * 1.5, 'two-finger pinch changes scene zoom');

    await click('[data-projection="orthographic"]');
    const handleSizes = () => evaluate(`(() => {
      const gizmo = document.querySelector('#transformGizmo');
      const points = (control) => control.dataset.hitPoints.split(';').map((point) => point.split(',').map(Number));
      const [start, end] = points(gizmo.querySelector('[data-kind="plane"][data-axes="0,1"]'));
      const projected = (axis) => {
        const [center, tip] = points(gizmo.querySelector('[data-kind="axis"][data-axis="' + axis + '"]'));
        return [tip[0] - center[0], tip[1] - center[1]];
      };
      const faces = Array.from(gizmo.querySelectorAll('.center-cube-face'), (face) => face.getBBox());
      return {
        plane: Math.hypot(end[0] - start[0], end[1] - start[1]),
        xLength: Math.hypot(...projected(0)),
        projectedWidth: [0, 1, 2].reduce((sum, axis) => sum + Math.abs(projected(axis)[0]), 0),
        center: Math.max(...faces.map((face) => face.x + face.width)) - Math.min(...faces.map((face) => face.x))
      };
    })()`);
    const moveHandles = await handleSizes();
    assert.ok(Math.abs(moveHandles.plane / moveHandles.xLength - 42 / 112.5) < 0.01, 'plane sides double in length');
    assert.ok(Math.abs(moveHandles.center / moveHandles.projectedWidth - 30 / 112.5) < 0.01, 'center cube sides double in length');
    await evaluate(`document.querySelector('[data-tool="resize"]').click()`);
    const scaleHandles = await handleSizes();
    assert.ok(Math.abs(scaleHandles.plane - moveHandles.plane) < 1, 'scale uses the enlarged plane');
    assert.ok(Math.abs(scaleHandles.center - moveHandles.center) < 1, 'scale uses the enlarged center cube');

    await rotate(580, 250, 'landscape');
    const scrollToActions = async (selector) => {
      const action = `${selector} .dialog-actions button:last-child`;
      await waitFor(`document.querySelector('${selector}').open`);
      assert.ok(await evaluate(`(() => {
        const dialog = document.querySelector('${selector}');
        return dialog.scrollHeight > dialog.clientHeight;
      })()`), `${selector} can scroll in a short viewport`);
      await evaluate(`{ const dialog = document.querySelector('${selector}'); dialog.scrollTop = dialog.scrollHeight; }`);
      assert.ok((await rect(action)).bottom <= (await rect(selector)).bottom, `${selector} can reach its bottom actions`);
      await evaluate(`document.querySelector('${selector}').close()`);
    };
    await evaluate(`document.querySelector('[data-action="theme"]').click()`);
    await waitFor(`document.querySelector('#themeDialog').open`);
    await evaluate(`document.querySelector('[data-settings-page="shortcuts"]').click()`);
    await scrollToActions('#themeDialog');
    await evaluate(`document.querySelector('[data-action="createTexture"]').click()`);
    await scrollToActions('#textureCreateDialog');

    const loaded = new Promise((resolve) => page.once('did-finish-load', resolve));
    page.reload();
    await loaded;
    await waitFor(`!document.querySelector('#startupCover')`);
    assert.deepEqual(
      await evaluate(`Array.from(document.querySelectorAll('[data-mobile-rotation]'), (field) => field.value)`),
      ['animate', 'paint']
    );
    await openProject();
    await rotate(412, 860, 'portrait');
    await evaluate(`document.querySelector('.mode-tab[data-mode="edit"]').click()`);
    assert.equal(await collapsed(), true);
    assert.deepEqual(await evaluate(`JSON.parse(localStorage.getItem('cubebricks.mobile.portrait-dividers.v1'))`), portraitHeights);

    await page.debugger.sendCommand('Page.enable');
    await page.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', { source: `
      const reply = (id, value) => queueMicrotask(() => window.dispatchEvent(
        new CustomEvent('cubebricks:workspace-result', { detail: { id, value } })
      ));
      window.CubeBricksAndroid = {
        orientation: () => matchMedia('(orientation: portrait)').matches ? 'portrait' : 'landscape',
        hasProjectFolder: () => localStorage.getItem('test-folder-granted') === 'true',
        chooseProjectFolder(id) {
          localStorage.setItem('test-folder-granted', 'true');
          reply(id, true);
        },
        projectWorkspace(id, action, key, name, content) {
          const projects = JSON.parse(localStorage.getItem('test-project-files') || '{}');
          if (action === 'write') {
            const journalId = key || crypto.randomUUID();
            const bytes = new TextEncoder().encode(content);
            projects[journalId] = { journalId, name: name + '.cbmodel', data: btoa(String.fromCharCode(...bytes)) };
            localStorage.setItem('test-project-files', JSON.stringify(projects));
            reply(id, journalId);
          } else if (action === 'list') reply(id, Object.values(projects));
          else if (action === 'read') reply(id, projects[key]);
        }
      };`
    });
    const reload = async () => {
      const loaded = new Promise((resolve) => page.once('did-finish-load', resolve));
      page.reload();
      await loaded;
      await waitFor(`!document.querySelector('#startupCover')`);
    };
    await reload();
    assert.equal(await evaluate('typeof window.CubeBricksAndroid?.projectWorkspace'), 'function');
    await openProject();
    await evaluate(`document.querySelector('[data-action="addCube"]').click(); document.querySelector('[data-action="save"]').click()`);
    await waitFor(`!!document.querySelector('.app-prompt-dialog[open]')`).catch(async (error) => {
      throw new Error(`${error.message}. Toast: ${await evaluate(`document.querySelector('#toast')?.textContent`)}`);
    });
    await evaluate(`document.querySelector('.app-prompt-actions button:last-child').click()`);
    await waitFor(`!document.querySelector('.app-prompt-dialog')`);
    assert.equal(await evaluate(`localStorage.getItem('test-project-files')`), null);
    await evaluate(`document.querySelector('[data-action="save"]').click()`);
    await waitFor(`!!document.querySelector('.app-prompt-dialog[open]')`);
    await evaluate(`document.querySelector('.app-prompt-actions .primary-button').click()`);
    await waitFor(`Object.keys(JSON.parse(localStorage.getItem('test-project-files') || '{}')).length === 1`);
    await evaluate(`document.querySelector('[data-action="addCube"]').click(); document.querySelector('[data-action="save"]').click()`);
    await waitFor(`Object.values(JSON.parse(localStorage.getItem('test-project-files'))).some(({data}) => JSON.parse(atob(data)).elements.length === 2)`);
    assert.equal(await evaluate(`Object.keys(JSON.parse(localStorage.getItem('test-project-files'))).length`), 1);
    await reload();
    await waitFor(`!!document.querySelector('[data-home-project]')`);
    await evaluate(`document.querySelector('[data-home-project]').click()`);
    await waitFor(`import('./editor/state.js').then(({state}) => !state.projectHomeActive && state.project.elements.length === 2)`);
    console.log('Mobile layout, tool toggles, gestures and workspace save/reopen passed.');
    clearTimeout(watchdog);
    app.exit(0);
  })
  .catch((error) => {
    console.error(error);
    app.exit(1);
  });
