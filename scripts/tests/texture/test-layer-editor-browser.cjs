const fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os');
const profile =
  process.env.CB_LAYER_EDITOR_PROFILE || require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cb-layer-editor-'));
if (
  path.dirname(path.resolve(profile)) !== path.resolve(os.tmpdir()) ||
  !path.basename(profile).startsWith('cb-layer-editor-')
)
  throw Error('Invalid test profile');
if (!process.versions.electron) {
  const env = { ...process.env, CB_LAYER_EDITOR_PROFILE: profile };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = require('node:child_process').spawn(require('electron'), ['--no-sandbox', __filename], {
    env,
    windowsHide: true,
    stdio: 'inherit'
  });
  child.on('exit', async (code) => {
    await fs.rm(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    process.exitCode = code ?? 1;
  });
} else {
  const { app, BrowserWindow } = require('electron');
  app.setPath('userData', profile);
  app.setPath('sessionData', profile);
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch('enable-unsafe-swiftshader');
  const timer = setTimeout(() => {
    console.error('Layer editor timed out');
    app.exit(1);
  }, 45000);
  app
    .whenReady()
    .then(async () => {
      const win = new BrowserWindow({
        show: false,
        width: 1360,
        height: 960,
        webPreferences: { offscreen: true, backgroundThrottling: false }
      });
      const errors = [];
      win.webContents.on('console-message', (event) => {
        if (event.level === 'error' && !event.message.startsWith('Failed to load resource:'))
          errors.push(event.message);
      });
      await win.loadFile(path.resolve('src/index.html'));
      const result = await win.webContents.executeJavaScript(`(async () => {
      const $ = selector => document.querySelector(selector), wait = ms => new Promise(resolve => setTimeout(resolve, ms));
      const checks = [], check = (name, ok) => { if (!ok) throw Error(name + '; '+$('#toast').textContent); checks.push(name); };
      const until = async (fn, name) => { for (let i=0;i<300;i++) { if (fn()) return; await wait(15); } throw Error(name); };
      await until(() => !$('#startupCover'), 'startup');
      const { state } = await import('./editor/state.js');
      $('[data-home-format="image"]').click(); $('#newModelTextureWidth').value=8; $('#newModelTextureHeight').value=8; $('#newModelProjectForm').requestSubmit();
      await until(() => state.project.formatId==='image' && $('#textureCanvas').width===8, 'image project'); await wait(100);
      $('[data-add-layer]').click(); await until(() => state.textureAssets[0]?.layers?.length===2 && document.querySelectorAll('[data-layer-row]').length===2, 'new layer');
      const imageTab=$('.project-tab.active').dataset.projectTab, list=$('#textureFeatureControls').closest('.texture-layer-panel-scroll'), imageParent=list.parentNode;
      const imageAsset=state.textureAssets[0], initial=JSON.stringify(imageAsset), dialog=$('#layerEditorDialog');
      async function open() { $('[data-open-layer-editor]').click(); await until(() => dialog.open && $('#layerEditorListHost').contains(list), 'list in editor'); await wait(30); }
      async function close(button=false) { button ? $('#closeLayerEditor').click() : dialog.close(); await until(() => !$('#layerEditorListHost').contains(list), 'list returned'); }
      for (let i=0;i<8;i++) {
        await open(); await close(i%2===0);
        check('image layers return to their visible dock '+i, list.parentNode===imageParent && list.closest('[data-panel]').dataset.panel==='imageLayers' && list.getBoundingClientRect().height>0);
      }
      check('opening settings does not alter layers', JSON.stringify(imageAsset)===initial);
      await open(); const layer=imageAsset.layers.find(layer=>layer.uid===imageAsset.activeLayerUid);
      $('#layerOpacityValue').value='75'; $('#layerOpacityValue').dispatchEvent(new Event('input',{bubbles:true})); $('#layerOpacityValue').dispatchEvent(new Event('change',{bubbles:true}));
      await close(true); await until(() => layer.opacity===75, 'property commit'); check('property edits survive closing', layer.opacity===75 && list.parentNode===imageParent);
      $('#newProjectTab').click(); $('[data-home-format="bedrock_entity"]').click(); $('#newModelProjectForm').requestSubmit(); await wait(80);
      $('[data-action="createTexture"]').click(); $('#textureCreateType').value='solid'; $('#textureCreateWidth').value=8; $('#textureCreateHeight').value=8; $('#textureCreateForm').requestSubmit();
      await until(() => state.textureAssets.length===1, 'model texture'); $('.mode-tab[data-mode="paint"]').click(); await wait(80);
      const modelTab=$('.project-tab.active').dataset.projectTab, modelParent=list.parentNode;
      await open(); await close(); check('model layers return to their own dock', list.parentNode===modelParent);
      $('[data-project-tab="'+imageTab+'"]').click(); await wait(80); await open();
      dialog.close(); $('[data-project-tab="'+modelTab+'"]').click(); await wait(120);
      check('queued close never moves model layers back to hidden image dock', list.parentNode===modelParent);
      await open(); dialog.close(); $('[data-project-tab="'+imageTab+'"]').click(); await wait(120);
      check('queued close never moves image layers back to hidden model dock', list.parentNode===imageParent);
      await open(); await close(true);
      check('one shared list remains accessible', document.querySelectorAll('.texture-layer-panel-scroll').length===1 && document.querySelectorAll('#textureFeatureControls').length===1 && list.getBoundingClientRect().height>0);
      const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_COMMENT); let node,markers=0; while(node=walker.nextNode()) if(node.data==='layer-list-dock-slot') markers++;
      check('closed settings retain no parked return markers', markers===0);
      return checks;
    })()`);
      if (errors.length) throw Error(errors.join('\n'));
      console.log('Layer editor lifecycle:', JSON.stringify(result));
      clearTimeout(timer);
      app.exit(0);
    })
    .catch((error) => {
      console.error(error);
      clearTimeout(timer);
      app.exit(1);
    });
}
