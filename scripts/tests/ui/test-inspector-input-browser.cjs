// Exercise real inspector handlers in a hidden, isolated editor window.
const fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os');
const profile =
  process.env.CB_INSPECTOR_TEST_PROFILE ||
  require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cb-inspector-input-'));
if (
  path.dirname(path.resolve(profile)) !== path.resolve(os.tmpdir()) ||
  !path.basename(profile).startsWith('cb-inspector-input-')
)
  throw Error('Invalid test profile');
if (!process.versions.electron) {
  const env = { ...process.env, CB_INSPECTOR_TEST_PROFILE: profile };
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
    console.error('Inspector input test timed out');
    app.exit(1);
  }, 45000);
  app
    .whenReady()
    .then(async () => {
      const win = new BrowserWindow({
        show: false,
        width: 1360,
        height: 960,
        webPreferences: { backgroundThrottling: false }
      });
      const wc = win.webContents,
        run = (source) => wc.executeJavaScript(source),
        wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      const checks = [],
        check = async (name, source) => {
          if (!(await run(source)))
            throw Error(
              name +
                '; ' +
                (await run(
                  'JSON.stringify({active:document.activeElement?.outerHTML, same:field()===window.originalField})'
                ))
            );
          checks.push(name);
        };
      await win.loadFile(path.resolve('src/index.html'));
      await run(`(async () => {
      window.$ = selector => document.querySelector(selector);
      const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
      while ($('#startupCover')) await wait(15);
      window.testState = (await import('./editor/state.js')).state;
      $('[data-home-format="bedrock_entity"]').click(); $('#newModelProjectForm').requestSubmit(); await wait(80);
      $('[data-action="addCube"]').click();
      window.field = () => $('#inspector [data-vector="position"][data-axis="0"]');
      window.lockRequests = 0;
      const request = document.documentElement.requestPointerLock.bind(document.documentElement);
      document.documentElement.requestPointerLock = () => { lockRequests++; return request(); };
    })()`);
      const click = async (modifiers = [], offset = null) => {
        const point = await run(
          `(() => { const r=field().getBoundingClientRect(); return {x:Math.round(r.x+${offset === null ? 'r.width/2' : offset}),y:Math.round(r.y+r.height/2)} })()`
        );
        for (const key of modifiers)
          wc.sendInputEvent({ type: 'keyDown', keyCode: key === 'shift' ? 'Shift' : 'Control', modifiers });
        wc.sendInputEvent({ type: 'mouseMove', ...point, modifiers });
        wc.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...point, modifiers });
        await wait(20);
        wc.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, ...point, modifiers });
        await wait(30);
        for (const key of [...modifiers].reverse())
          wc.sendInputEvent({ type: 'keyUp', keyCode: key === 'shift' ? 'Shift' : 'Control' });
      };
      for (const modifiers of [[], ['shift'], ['control'], ['shift', 'control']]) {
        await click(modifiers);
        await check(
          'click enters input with ' + (modifiers.join('+') || 'no modifier'),
          'document.activeElement===field()'
        );
        await wc.insertText('12');
        await check(
          'typed number reaches model with ' + (modifiers.join('+') || 'no modifier'),
          'testState.project.getNode(testState.selectedUid).position[0]===12'
        );
      }
      await check('ordinary clicks never lock the cursor', 'lockRequests===0 && !document.pointerLockElement');
      await click();
      await wc.insertText('-');
      await check(
        'an unfinished minus does not reset model to zero',
        'testState.project.getNode(testState.selectedUid).position[0]===12 && document.activeElement===field()'
      );
      await run('field().select()');
      await wc.insertText('1');
      await run(
        `window.originalField=field(); $('[data-node-toggle="visible"][data-node-uid="'+testState.selectedUid+'"]').click();`
      );
      await check(
        'background property update runs without focusing its button',
        'testState.project.getNode(testState.selectedUid).visible===false'
      );
      await check(
        'same-selection refresh preserves live input',
        'field()===originalField && document.activeElement===originalField'
      );
      for (const text of ['2', '.', '5']) {
        await wc.insertText(text);
        await wait(120);
      }
      await wait(1100);
      await check(
        'multi-character decimal survives delayed redraw',
        'field()===originalField && document.activeElement===originalField && field().value==="12.5" && testState.project.getNode(testState.selectedUid).position[0]===12.5'
      );
      // Hidden windows change activeElement without native focus boundary events.
      await run(
        `$('#outlinerSearch').focus(); originalField.dispatchEvent(new FocusEvent('focusout',{bubbles:true,relatedTarget:$('#outlinerSearch')}));`
      );
      await wait(30);
      await check(
        'deferred redraw completes after leaving the field',
        'field()!==originalField && document.activeElement.id==="outlinerSearch"'
      );
      for (const modifiers of [{ shiftKey: true }, { ctrlKey: true }, { shiftKey: true, ctrlKey: true }]) {
        await run(
          `window.beforeWheel=Number(field().value); field().dispatchEvent(new PointerEvent('pointerover',{bubbles:true}));`
        );
        await wait(220);
        await run(
          `field().dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,deltaY:0,deltaX:-100,...${JSON.stringify(modifiers)}}));`
        );
        await check(
          'horizontal modifier wheel changes model ' + JSON.stringify(modifiers),
          'Number(field().value)>beforeWheel && testState.project.getNode(testState.selectedUid).position[0]===Number(field().value)'
        );
      }
      for (const modifiers of [['shift'], ['control'], ['shift', 'control']]) {
        await run('window.beforeArrow=Number(field().value)');
        await click(modifiers, 'r.width-4');
        await check(
          'arrow click accepts ' + modifiers.join('+'),
          'Number(field().value)>beforeArrow && testState.project.getNode(testState.selectedUid).position[0]===Number(field().value)'
        );
      }
      await check('arrow clicks never lock the cursor', 'lockRequests===0 && !document.pointerLockElement');
      await click();
      await run(`window.previousField=field(); $('[data-action="addCube"]').click();`);
      await check(
        'selecting another cube rebuilds the correct properties',
        'field()!==previousField && !previousField.isConnected'
      );
      await click();
      await run(`window.previousField=field(); $('[data-inspector-page="modifiers"]').click();`);
      await check(
        'changing inspector page is immediate',
        '!previousField.isConnected && testState.inspectorPage==="modifiers"'
      );
      console.log('Inspector input:', JSON.stringify(checks));
      clearTimeout(timer);
      win.destroy();
      app.exit(0);
    })
    .catch((error) => {
      console.error(error);
      clearTimeout(timer);
      app.exit(1);
    });
}
