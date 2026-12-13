const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');

if (!process.versions.electron) {
  const { spawnSync } = require('node:child_process');
  const { mkdtempSync, rmSync } = require('node:fs');
  const root = mkdtempSync(path.join(os.tmpdir(), 'cubebricks-model-conversion-'));
  const env = { ...process.env, CUBEBRICKS_CONVERSION_TEST_PROFILE: root };
  delete env.ELECTRON_RUN_AS_NODE;
  const result = spawnSync(require('electron'), ['--no-sandbox', __filename], {
    env, stdio: 'inherit', windowsHide: true, timeout: 60000
  });
  if (result.error) console.error(result.error);
  if (path.dirname(root) === path.resolve(os.tmpdir()) && path.basename(root).startsWith('cubebricks-model-conversion-'))
    rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  process.exit(result.error ? 1 : result.status ?? 1);
}

const { app, BrowserWindow, dialog, nativeImage } = require('electron');
const { ProjectJournal } = require('../../../electron/journal/project-journal.cjs');
const { openIndexedArchive } = require('../../../electron/journal/archive-index.cjs');
const { isArchiveV2 } = require('../../../electron/journal/archive-codec.cjs');
const { packZip } = require('../../../electron/io/zip-store.cjs');

async function verify(root) {
  const output = path.join(root, 'output');
  await fs.mkdir(output);
  const png = nativeImage.createFromBitmap(Buffer.from([0, 0, 255, 255]), { width: 1, height: 1 });
  const green = nativeImage.createFromBitmap(Buffer.from([0, 255, 0, 255]), { width: 1, height: 1 });
  const model = {
    name: 'Layered prism', formatId: 'bedrock_entity', modelType: 'bedrock', textureSize: [1, 1],
    elements: [{ uid: 'prism', type: 'shape', shapeType: 'polygon_prism', name: 'prism' }],
    groups: [], outliner: ['prism'],
    textures: [{ uuid: 'tex', id: '0', name: 'layered.png', source: png.toDataURL(),
      layers: [{ uid: 'layer', name: 'top', source: green.toDataURL(), opacity: 100 }] }]
  };
  const input = path.join(root, 'prism.cbmodel');
  const broken = path.join(root, 'broken.cbmodel');
  const legacy = path.join(root, 'legacy.cbmodel');
  const plain = path.join(root, 'mobile.cbmodel');
  const blockbench = path.join(root, 'external.bbmodel');
  const collision = path.join(output, 'prism.bbmodel');
  const journal = await new ProjectJournal(path.join(root, 'source-history')).initialize({
    ...model, name: 'Earlier revision', elements: [], outliner: []
  });
  await journal.commit(model, 'core.project.information');
  await journal.archive(input);
  const archive = await fs.readFile(input);
  await Promise.all([
    fs.writeFile(broken, '{'),
    fs.writeFile(legacy, packZip([...openIndexedArchive(archive)])),
    fs.writeFile(plain, JSON.stringify(model)),
    fs.writeFile(collision, 'existing'),
    fs.writeFile(path.join(root, 'external.png'), png.toPNG()),
    fs.writeFile(blockbench, JSON.stringify({
      name: 'Linked texture', meta: { format_version: '4.10', model_format: 'bedrock' },
      elements: [{ type: 'cube', uuid: 'cube', from: [0, 0, 0], to: [1, 1, 1],
        faces: { north: { uv: [0, 0, 1, 1], texture: 0 } } }],
      outliner: [{ uuid: 'group', name: 'bone', origin: [0, 0, 0], children: ['cube'] }],
      textures: [{ uuid: 'external', id: '0', name: 'external.png', relative_path: 'external.png' }]
    }))
  ]);
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [output] });
  require('../../../electron/main.cjs');
  await app.whenReady();
  const contents = BrowserWindow.getAllWindows()[0].webContents;
  if (contents.isLoading()) await new Promise((resolve) => contents.once('did-finish-load', resolve));
  const waitFor = (condition) => contents.executeJavaScript(`(async () => {
    for (let attempt = 0; attempt < 200; attempt++) {
      if (${condition}) return true;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    return false;
  })()`);
  assert.ok(await waitFor(`!document.querySelector('#startupCover')`));
  const originalTabs = await contents.executeJavaScript(`document.querySelectorAll('.project-tab').length`);
  await contents.executeJavaScript(`document.querySelector('#homeTools').click();
    document.querySelector('[data-home-tool="models"]').click();`);
  assert.ok(await contents.executeJavaScript(`document.querySelector('[data-home-tool-page="uv"]').hidden`));
  contents.debugger.attach('1.3');
  const send = (name, parameters = {}) => contents.debugger.sendCommand(name, parameters);
  const { root: documentRoot } = await send('DOM.getDocument');
  const { nodeId } = await send('DOM.querySelector', {
    nodeId: documentRoot.nodeId, selector: '[data-home-tool-page="models"] input[type=file]'
  });
  await send('DOM.setFileInputFiles', { nodeId, files: [input, broken, blockbench, legacy, plain] });
  assert.ok(await waitFor(`!document.querySelector('[data-model-convert-run]').disabled`));
  await contents.executeJavaScript(`document.querySelector('[data-model-convert-run]').click()`);
  assert.ok(await waitFor(`document.querySelector('[data-home-tool-page="models"] progress').value === 5
    && !document.querySelector('[data-model-convert-run]').disabled`),
    await contents.executeJavaScript(`document.querySelector('[data-home-tool-page="models"]').textContent`));
  assert.deepEqual((await fs.readdir(output)).sort(), [
    'external.cbmodel', 'legacy.bbmodel', 'mobile.bbmodel', 'prism-2.bbmodel', 'prism.bbmodel'
  ]);
  assert.equal(await fs.readFile(collision, 'utf8'), 'existing');
  assert.deepEqual(await fs.readFile(input), archive);
  for (const name of ['legacy.bbmodel', 'mobile.bbmodel', 'prism-2.bbmodel']) {
    const baked = JSON.parse(await fs.readFile(path.join(output, name), 'utf8'));
    assert.equal(baked.name, 'Layered prism');
    assert.ok(baked.elements.length && baked.elements.every((element) => element.type === 'cube'));
    assert.ok(baked.outliner.length);
    assert.deepEqual([...nativeImage.createFromDataURL(baked.textures[0].source).toBitmap().subarray(0, 4)],
      [0, 255, 0, 255], 'Blockbench output has the baked green layer');
  }
  const converted = await fs.readFile(path.join(output, 'external.cbmodel'));
  assert.ok(isArchiveV2(converted));
  const snapshot = await ProjectJournal.readArchiveSnapshot(converted);
  assert.equal(snapshot.elements[0].uid, 'cube');
  assert.deepEqual(snapshot.groups[0].children, ['cube']);
  assert.equal(snapshot.textures[0].source, png.toDataURL());
  assert.equal(await contents.executeJavaScript(`document.querySelectorAll('.model-conversion-list .is-error').length`), 1);
  assert.equal(await contents.executeJavaScript(`document.querySelectorAll('.project-tab').length`), originalTabs);
  assert.deepEqual(await contents.executeJavaScript('window.cubeBricksDesktop.listWorkspaceProjects()'), []);
  contents.debugger.detach();
  console.log('Mixed batch converted current, legacy and mobile CBMODEL inputs, baked shapes and pixels, and embedded BBMODEL textures.');
}

void (async () => {
  const root = process.env.CUBEBRICKS_CONVERSION_TEST_PROFILE;
  assert.ok(root && path.dirname(root) === path.resolve(os.tmpdir()) && path.basename(root).startsWith('cubebricks-model-conversion-'));
  app.setPath('userData', root);
  app.setPath('sessionData', root);
  app.setPath('documents', root);
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch('enable-unsafe-swiftshader');
  app.on('browser-window-created', (_event, win) => {
    win.hide();
    win.webContents.setBackgroundThrottling(false);
  });
  try {
    await verify(root);
  } finally {
    app.removeAllListeners('window-all-closed');
    for (const win of BrowserWindow.getAllWindows()) win.destroy();
  }
})().then(() => app.exit(0), (error) => { console.error(error); app.exit(1); });
