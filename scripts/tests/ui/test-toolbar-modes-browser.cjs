const fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os');
const directory = path.resolve(
  process.env.CUBEBRICKS_TOOLBAR_TEST_PROFILE ||
    require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cubebricks-toolbar-'))
);
if (
  path.dirname(directory) !== path.resolve(os.tmpdir()) ||
  !path.basename(directory).startsWith('cubebricks-toolbar-')
)
  throw Error('Invalid test profile');
if (!process.versions.electron) {
  const env = { ...process.env, CUBEBRICKS_TOOLBAR_TEST_PROFILE: directory };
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
    console.error('Toolbar mode test timed out');
    app.exit(1);
  }, 30000);
  app
    .whenReady()
    .then(async () => {
      const win = new BrowserWindow({
        show: false,
        width: 1280,
        height: 900,
        webPreferences: { offscreen: true, backgroundThrottling: false }
      });
      await win.loadFile(path.resolve('src/index.html'));
      const result = await win.webContents.executeJavaScript(`(async()=>{
      const $=s=>document.querySelector(s),wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
      const checks={},assert=(key,value)=>{checks[key]=!!value;if(!value)throw Error(key)};
      for(let i=0;i<200&&$('#startupCover');i++)await wait(20);
      $('[data-home-format="bedrock_entity"]').click();$('#newModelProjectForm').requestSubmit();await wait(100);
      const {state}=await import('./editor/state.js');
      const {configRegistry,ConfigKey}=await import('./common/config/app-config.js');
      const root=$('#transformSpaceControl'),render=$('#viewportRenderMenu'),menu=$('#renderModeMenu');
      const enter=el=>el.dispatchEvent(new PointerEvent('pointerenter'));
      const leave=el=>el.dispatchEvent(new PointerEvent('pointerleave'));
      const wheel=(el,delta=100,extra={})=>{const e=new WheelEvent('wheel',{bubbles:true,cancelable:true,deltaY:delta,...extra});el.dispatchEvent(e);return e};
      const x=()=>new DOMMatrixReadOnly(getComputedStyle(root,'::before').transform).m41;
      $('#sceneCanvas').focus();const focus=document.activeElement;
      await wait(230);enter(root);wheel(root);assert('spaceHoverDelay',state.transformSpace==='self');
      await wait(215);const old=x();wheel(root);assert('spaceWrapForward',state.transformSpace==='global');
      await wait(35);const moving=x();assert('highlightMovesOverTime',moving>0&&moving<old);
      assert('highlightDuration',getComputedStyle(root,'::before').transitionDuration.split(',')[0]==='0.2s');
      await wait(220);assert('highlightSettles',Math.abs(x()-$('[data-transform-space="global"]').offsetLeft)<.1);
      wheel(root);assert('spaceDoesNotRestartDelay',state.transformSpace==='parent');
      wheel(root);assert('spaceAdvances',state.transformSpace==='self');
      wheel(root);wheel(root,-100);assert('spaceWrapReverse',state.transformSpace==='self');
      assert('wheelPreservesFocus',document.activeElement===focus);
      leave(root);enter(root);wheel(root);assert('spaceDelayResetsOnLeave',state.transformSpace==='self');
      await wait(215);for(let i=0;i<3;i++)wheel(root,10);assert('fineWheelAccumulates',state.transformSpace==='self');
      wheel(root,10);assert('fineWheelCompletesNotch',state.transformSpace==='global');
      $('[data-tool="rotate"]').click();assert('toolSpacesRemainIndependent',state.transformSpace==='self');
      $('[data-tool="move"]').click();assert('moveSpaceRemembered',state.transformSpace==='global');
      enter(render);const initial=state.renderMode;wheel($('#renderModeButton'));assert('renderHoverDelay',state.renderMode===initial);
      await wait(215);wheel($('#renderModeButton'));assert('renderAdvances',state.renderMode==='normal');
      wheel($('#renderModeButton'));assert('renderWrapForward',state.renderMode==='wireframe');
      wheel($('#renderModeButton'),-100);assert('renderWrapReverse',state.renderMode==='normal');
      $('#renderModeButton').click();assert('renderMenuOpens',!menu.hidden);
      wheel(menu.querySelector('svg'));assert('wheelOverMenu',state.renderMode==='wireframe');
      assert('wheelKeepsMenuOpen',!menu.hidden&&$('#renderModeButton').getAttribute('aria-expanded')==='true');
      wheel(menu);assert('continuousMenuWheel',state.renderMode==='solid'&&menu.querySelector('[data-render-mode="solid"]').classList.contains('active'));
      menu.querySelector('[data-render-mode="textured"]').click();assert('menuClickStillCloses',state.renderMode==='textured'&&menu.hidden);
      configRegistry.set(ConfigKey.LANGUAGE,'en');await wait(260);
      const active=root.querySelector('.active');
      assert('highlightTracksTranslatedWidths',Math.abs(x()-active.offsetLeft)<.1&&Math.abs(parseFloat(getComputedStyle(root,'::before').width)-active.offsetWidth)<.1);
      return checks;
    })()`);
      console.log(JSON.stringify(result));
      clearTimeout(timer);
      app.exit(0);
    })
    .catch((error) => {
      console.error(error);
      clearTimeout(timer);
      app.exit(1);
    });
}
