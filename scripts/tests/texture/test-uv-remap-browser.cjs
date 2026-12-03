const fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os');
if (!process.versions.electron) {
  const root = require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cubebricks-uv-remap-'));
  const env = { ...process.env, CUBEBRICKS_UV_REMAP_TEST: root };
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
    if (path.dirname(root) !== path.resolve(os.tmpdir()) || !path.basename(root).startsWith('cubebricks-uv-remap-'))
      throw Error('Invalid test profile');
    await fs.rm(root, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 });
    process.exitCode = code ?? 1;
  });
} else {
  const { app, BrowserWindow, dialog, shell } = require('electron');
  const root = process.env.CUBEBRICKS_UV_REMAP_TEST;
  if (
    !root ||
    path.dirname(root) !== path.resolve(os.tmpdir()) ||
    !path.basename(root).startsWith('cubebricks-uv-remap-')
  )
    throw Error('Invalid test profile');
  const output = path.join(root, 'batch-output');
  require('node:fs').mkdirSync(output);
  app.setPath('userData', root);
  app.setPath('sessionData', root);
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch('enable-unsafe-swiftshader');
  let revealed = null;
  shell.showItemInFolder = (file) => {
    revealed = file;
  };
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [output] });
  const failures = [],
    timeout = setTimeout(() => {
      console.error('UV remap browser timed out');
      app.exit(1);
    }, 90000);
  app.on('browser-window-created', (_event, window) => {
    window.hide();
    window.webContents.setBackgroundThrottling(false);
  });
  app.on('web-contents-created', (_event, contents) =>
    contents.on('console-message', (event) => {
      if (event.level === 'error' && !event.message.startsWith('Failed to load resource:'))
        failures.push(event.message);
    })
  );
  require('../../../electron/main.cjs');
  app.whenReady().then(async () => {
    try {
      const contents = BrowserWindow.getAllWindows()[0].webContents;
      if (contents.isLoading()) await new Promise((resolve) => contents.once('did-finish-load', resolve));
      const project = await contents.executeJavaScript(`(async () => {
        const $ = s => document.querySelector(s), wait = ms => new Promise(resolve => setTimeout(resolve, ms));
        const assert = (value, message) => { if (!value) throw Error(message); };
        async function until(fn, message) { for (let i = 0; i < 350; i++) { if (await fn()) return; await wait(25); } throw Error(message + ': ' + $('#toast')?.textContent); }
        await until(() => !$('#startupCover'), 'startup');
        assert($('#homeTools').parentElement.classList.contains('project-home-types')
          && $('#homeFormatList').nextElementSibling === $('#homeOtherHeading')
          && $('#homeOtherHeading').nextElementSibling === $('#homeTools'), 'toolbox entry follows the Other heading in the left home sidebar');
        $('#homeTools').click();
        assert($('#homeToolsDialog').open && $('#homeToolsDialog .settings-nav') && $('#homeToolsDialog .home-tools-content'), 'large styled home tools window');
        $('#homeToolsDialog .close-button').click();
        $('[data-home-format="bedrock_entity"]').click(); $('#newModelProjectForm').requestSubmit();
        const { state } = await import('./editor/state.js');
        await until(() => !state.projectHomeActive, 'create project');
        $('[data-action="addCube"]').click(); $('[data-action="addCube"]').click();
        for (const [name, color] of [['red', '#ff0000'], ['blue', '#0000ff']]) {
          $('[data-action="createTexture"]').click(); $('#textureCreateType').value = 'solid';
          $('#textureCreateName').value = name; $('#textureCreateColor').value = color;
          $('#textureCreateWidth').value = '8'; $('#textureCreateHeight').value = '8';
          $('#textureCreateForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
          await until(() => state.textureAssets.length === (name === 'red' ? 1 : 2), 'create source texture');
        }
        state.project.elements.forEach((cube, index) => { cube.uvMode = 'face'; cube.autoUv = false;
          cube.faces = Object.fromEntries(['north', 'east', 'south', 'west', 'up', 'down'].map(face => [face,
            { texture: '#' + state.textureAssets[index]._uid, uv: [0, 0, 2, 2], rotation: 0 }])); });
        delete state.project.elements[1].faces.south.texture;
        const journalId = $('.project-tab.active[data-project-tab]').dataset.projectTab;
        const graph = () => window.cubeBricksDesktop.projectHistoryGraph({ journalId });
        async function generate(count) {
          $('[data-action="createTexture"]').click(); $('#textureCreateType').value = 'template';
          $('#textureCreateName').value = 'merged'; $('#textureTemplateBoxUv').checked = false;
          $('#textureTemplateSelectedOnly').checked = false; $('#textureTemplateKeepMulti').checked = true;
          $('#textureTemplateKeepLayers').checked = false;
          $('#textureCreateForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
          await until(async () => state.textureAssets.length === count && (await graph()).nodes.filter(node => node.uvRemap).length === count - 2, 'template UV record persisted');
        }
        await generate(3); const first = (await graph()).nodes.find(node => node.uvRemap);
        assert(first.uvRemap.changes === 11 && first.uvRemap.added === 1, 'existing and new UVs are separated: ' + JSON.stringify(first.uvRemap));
        await generate(4); const second = (await graph()).nodes.filter(node => node.uvRemap).at(-1);
        assert(second.sequence !== first.sequence, 'successive templates remain separate history operations');
        $('[data-action="history"]').click();
        await until(() => $('#projectHistoryGraph [data-history-node="' + first.sequence + '"] .history-uv-remap-marker'), 'automatic diamond history marker');
        const marker = $('#projectHistoryGraph [data-history-node="' + first.sequence + '"] .history-uv-remap-marker');
        marker.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 600, clientY: 300 }));
        const entry = [...document.querySelectorAll('.context-menu button')].find(button => button.textContent.includes('.cbuv'));
        assert(entry, 'history context menu exposes the matching UV file'); entry.click();
        $('#closeProjectHistory').click();
        $('[data-action="undo"]').click(); await until(() => state.textureAssets.length === 3, 'template undo');
        await until(async () => (await graph()).current === first.sequence, 'template undo receipt');
        $('#newProjectTab').click(); await until(() => state.projectHomeActive, 'home tab'); $('#homeTools').click();
        return { journalId, first, second };
      })()`);
      const directory = path.join(root, 'working-projects', 'projects', project.journalId);
      const recordPath = path.join(directory, project.first.uvRemap.file),
        record = JSON.parse(await fs.readFile(recordPath, 'utf8'));
      if (revealed !== recordPath) throw Error('History did not reveal its own durable UV record');
      if ((await fs.readdir(path.join(directory, 'uv_remaps'))).length !== 2)
        throw Error('Undo removed UV records or duplicated a template record');
      const result = await contents.executeJavaScript(`(async () => {
        const record = ${JSON.stringify(record)}, $ = s => document.querySelector(s), wait = ms => new Promise(resolve => setTimeout(resolve, ms));
        const assert = (value, message) => { if (!value) throw Error(message); };
        const file = (name, color) => {
          const canvas = document.createElement('canvas'); canvas.width = canvas.height = 8;
          const context = canvas.getContext('2d'); context.fillStyle = color; context.fillRect(0, 0, 8, 8);
          return new File([Uint8Array.from(atob(canvas.toDataURL('image/png').split(',')[1]), char => char.charCodeAt(0))], name, { type: 'image/png' });
        };
        const { state } = await import('./editor/state.js');
        const projectBeforeDrop = state.project, texturesBeforeDrop = state.textureAssets.length;
        const drop = (element, files) => {
          const transfer = new DataTransfer(); files.forEach(file => transfer.items.add(file));
          element.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: transfer }));
          const event = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer });
          element.dispatchEvent(event); assert(event.defaultPrevented, 'utility drop is consumed');
        };
        drop($('[data-uv-map-drop]'), [new File([JSON.stringify(record)], 'merged.cbuv')]);
        for (let i = 0; i < 100 && document.querySelectorAll('[data-source-texture]').length !== 2; i++) await wait(20);
        const groups = [...document.querySelectorAll('[data-source-texture]')]; assert(groups.length === 2, 'multi-source record creates two input groups');
        for (let i = 0; i < 200 && (!$('[data-uv-preview-side="before"][data-uv-preview-drawn]')
          || !$('[data-uv-preview-side="after"][data-uv-preview-drawn]')); i++) await wait(20);
        const coloredPixels = canvas => {
          assert(canvas, 'UV preview is painted immediately after importing the record');
          const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
          let count = 0;
          for (let i = 0; i < pixels.length; i += 4) if (pixels[i + 3] > 20
            && Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) - Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) > 70) count++;
          return count;
        };
        assert(coloredPixels($('[data-uv-preview-side="before"][data-uv-preview-drawn]')) > 100, 'old UV outlines display the full-texture corner gradient');
        assert(coloredPixels($('[data-uv-preview-side="after"][data-uv-preview-drawn]')) > 30, 'new UV outlines carry the old colors');
        groups.forEach((group, index) => {
          const destination = index ? $('[data-uv-preview-source="' + group.dataset.sourceTexture + '"] canvas') : group;
          drop(destination, [file(index ? 'base-blue.png' : 'variant-red.png', index ? '#0000ff' : '#ff0000')]);
          if (!index) drop(group.querySelector('li'), [file('variant-green.png', '#00ff00')]);
        });
        assert(groups[0].querySelectorAll('li').length === 2 && groups[1].querySelectorAll('li').length === 1, 'dropping more PNGs appends to the chosen group');
        assert(state.project === projectBeforeDrop && state.textureAssets.length === texturesBeforeDrop, 'tool drops never become project imports');
        drop($('[data-uv-map-drop]'), [file('ambiguous.png', '#ffffff')]);
        assert(groups[0].querySelectorAll('li').length === 2 && groups[1].querySelectorAll('li').length === 1,
          'a multi-source drop outside its group never guesses the source');
        assert(!$('[data-uv-map-run]').disabled, 'unequal input groups can run'); $('[data-uv-map-run]').click();
        for (let i = 0; i < 500; i++) {
          if (!$('[data-uv-map-run]').disabled && $('[data-uv-map-status]').textContent.includes('batch-output')) {
            await wait(80);
            return { inputGroups: groups.length, nativeDrops: true, gradientComparison: true, status: $('[data-uv-map-status]').textContent };
          }
          await wait(20);
        }
        throw Error('Batch did not finish: ' + $('[data-uv-map-status]').textContent);
      })()`);
      const capture = await contents.capturePage();
      await fs.mkdir(path.resolve('build/performance'), { recursive: true });
      await fs.writeFile(path.resolve('build/performance/uv-remap-toolbox.png'), capture.toPNG());
      const { decodePng } = require('../../../electron/journal/texture-delta.cjs');
      const names = (await fs.readdir(output)).filter((name) => name.endsWith('.png')).sort();
      if (names.length !== 2) throw Error('Unequal groups did not export two variants');
      for (const [index, name] of names.entries()) {
        const image = decodePng(
          'data:image/png;base64,' + (await fs.readFile(path.join(output, name))).toString('base64')
        );
        for (const mapping of record.changes) {
          const after = mapping.after,
            x = Math.floor((after.slots[0][0] + after.slots[3][0]) / 2),
            y = Math.floor((after.slots[0][1] + after.slots[3][1]) / 2);
          const pixel = (y * image.width + x) * 4;
          const blue = mapping.before.textureUid === record.sourceTextures[1].uid;
          const expected = blue
            ? [0, 0, 255, 255]
            : name.startsWith('variant-green')
              ? [0, 255, 0, 255]
              : [255, 0, 0, 255];
          if (expected.some((value, channel) => image.rgba[pixel + channel] !== value))
            throw Error('Merged batch pixels lost source correspondence or last-input reuse');
        }
      }
      const single = await contents.executeJavaScript(`(async () => {
        const record = ${JSON.stringify(record)}, $ = s => document.querySelector(s), wait = ms => new Promise(resolve => setTimeout(resolve, ms));
        const first = record.sourceTextures[0].uid;
        record.changes = record.changes.filter(mapping => mapping.before.textureUid === first);
        record.unchanged = []; record.removed = [];
        const canvas = document.createElement('canvas'); canvas.width = canvas.height = 8;
        const transfer = new DataTransfer();
        transfer.items.add(new File([JSON.stringify(record)], 'single.cbuv'));
        transfer.items.add(new File([Uint8Array.from(atob(canvas.toDataURL('image/png').split(',')[1]), char => char.charCodeAt(0))], 'shared.png', { type: 'image/png' }));
        $('#homeToolsDialog .dialog-heading').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
        for (let i = 0; i < 100; i++) {
          if (document.querySelectorAll('[data-source-texture]').length === 1 && $('[data-source-texture] li')) return true;
          await wait(20);
        }
        throw Error('Mixed record/image drop did not populate the single source group');
      })()`);
      if (failures.length) throw Error(failures.join('\n'));
      console.log(
        'UV remap browser:',
        JSON.stringify({
          ...result,
          mixedSingleSourceDrop: single,
          historyDiamonds: true,
          revealFile: true,
          undoKeepsFiles: true,
          variants: names
        })
      );
      clearTimeout(timeout);
      app.exit(0);
    } catch (error) {
      console.error(error);
      if (failures.length) console.error(failures.join('\n'));
      clearTimeout(timeout);
      app.exit(1);
    }
  });
}
