// Isolated offscreen renderer; no desktop input or user profile access.
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const profile = path.resolve(
  process.env.CUBEBRICKS_LOCALE_PROFILE || require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cubebricks-locales-'))
);
if (path.dirname(profile) !== path.resolve(os.tmpdir()) || !path.basename(profile).startsWith('cubebricks-locales-'))
  throw Error('Invalid locale test profile');

async function inspectLocale(code) {
  const wait = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  for (let attempt = 0; !window.CubeBricks?.config && attempt < 150; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  const { BUILTIN_LOCALES } = await import('./common/i18n/builtins.js');
  const locale = BUILTIN_LOCALES.find((locale) => locale.code === code);
  const check = (condition, message) => {
    if (!condition) throw Error(code + ': ' + message);
  };
  check(window.CubeBricks.config.get('application.language') === code, 'saved language restored after reload');
  document.querySelector('[data-action="theme"]').click();
  document.querySelector('[data-settings-page="general"]').click();
  await wait();
  await wait();
  const select = document.querySelector('#languageSelect');
  check(select.options.length === 12, 'all 12 language options are present');
  check(select.value === code, 'language selector follows configuration');
  for (const option of BUILTIN_LOCALES) {
    check(
      [...select.options].find((node) => node.value === option.code)?.textContent === option.label,
      'native language names stay unchanged: ' + option.code
    );
  }
  check(
    document.querySelector('#themeDialog h2').textContent === locale.messages['ui.cubebricks-settings'],
    'settings title translated'
  );
  const text = select.querySelector('selectedcontent');
  check(text?.textContent === locale.label, 'native selected label renders');
  const range = document.createRange();
  range.selectNodeContents(text);
  const rect = range.getBoundingClientRect(),
    control = select.getBoundingClientRect();
  check(
    rect.height > 0 && rect.top >= control.top && rect.bottom <= control.bottom,
    'selected text fits control height'
  );

  // Menus and controls created after the switch use the same observer path.
  const probe = document.createElement('div');
  probe.innerHTML = '<button title="物件屬性">物件屬性</button><input placeholder="物件屬性">';
  document.body.append(probe);
  await wait();
  await wait();
  const expected = locale.messages['ui.object-properties'];
  check(probe.querySelector('button').textContent === expected, 'late-added label translated');
  check(probe.querySelector('button').title === expected, 'late-added tooltip translated');
  check(probe.querySelector('input').placeholder === expected, 'late-added placeholder translated');
  probe.remove();
  document.querySelector('#themeDialog').close();
  return code;
}

if (!process.versions.electron) {
  const env = { ...process.env, CUBEBRICKS_LOCALE_PROFILE: profile };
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
    await fs.rm(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    process.exitCode = code ?? 1;
  });
} else {
  const { app, BrowserWindow } = require('electron');
  // The real main process loads these ESM locale tables through CommonJS too.
  const { isBuiltinUiLanguage } = require('../../../electron/settings/dialog-i18n.cjs');
  if (!isBuiltinUiLanguage('ja')) throw Error('Native dialog locale modules failed to load in Electron');
  app.setPath('userData', profile);
  app.setPath('sessionData', profile);
  app.disableHardwareAcceleration();
  const timer = setTimeout(() => {
    console.error('Locale browser test timed out');
    app.exit(1);
  }, 60000);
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
      const passed = [];
      for (const code of ['ja', 'ko', 'es', 'pt-BR', 'fr', 'de', 'ru', 'it']) {
        await window.webContents.executeJavaScript(`(async () => {
        while (!window.CubeBricks?.config) await new Promise(resolve => setTimeout(resolve, 50));
        window.CubeBricks.config.set('application.language', ${JSON.stringify(code)});
      })()`);
        // A fresh renderer verifies startup/persistence, not just in-memory text.
        await window.loadFile(path.resolve('src/index.html'));
        passed.push(
          await window.webContents.executeJavaScript(`(${inspectLocale.toString()})(${JSON.stringify(code)})`)
        );
      }
      console.log(
        `Offline locale browser checks passed: ${passed.join(', ')}; reload, settings, labels, tooltips and placeholders.`
      );
      clearTimeout(timer);
      app.exit(0);
    })
    .catch((error) => {
      clearTimeout(timer);
      console.error(error);
      app.exit(1);
    });
}
