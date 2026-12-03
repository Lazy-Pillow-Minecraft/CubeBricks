const fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os');

async function runChecks() {
  const wait = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  while (document.querySelector('#startupCover')) await new Promise((resolve) => setTimeout(resolve, 25));
  const checks = [],
    check = (value, message) => {
      if (!value) throw Error(message);
      checks.push(message);
    };
  document.querySelector('[data-home-format="bedrock_entity"]').click();
  document.querySelector('#newModelProjectForm').requestSubmit();
  window.CubeBricks.config.set('application.language', 'zh-Hans');
  await wait();
  await wait();
  const render = document.querySelector('#minecraftRenderType'),
    label = () => render.querySelector('selectedcontent');
  render.value = 'translucent_smooth';
  render.dispatchEvent(new Event('change', { bubbles: true }));
  await wait();
  await wait();
  check(getComputedStyle(render).width === '88px', 'render selector retains its original width');
  check(
    label().textContent.trim() === render.selectedOptions[0].textContent.trim(),
    'native selected content follows value changes'
  );
  check(label().hasAttribute('data-overflow'), 'only overflowing text starts scrolling');
  const animation = label().getAnimations()[0];
  check(Boolean(animation), 'overflow uses a compositor animation');
  animation.currentTime = Number(animation.effect.getTiming().duration) * 0.9;
  await wait();
  const movement = new DOMMatrix(getComputedStyle(label()).transform).m41;
  check(movement < -10, 'the label scrolls to reveal its hidden end');
  check(
    Math.abs(movement + label().scrollWidth - label().parentElement.clientWidth) < 1,
    'scroll distance matches the exact overflow'
  );
  check(
    getComputedStyle(label().parentElement).overflow === 'hidden',
    'moving text is clipped before the fixed picker arrow'
  );
  render.value = 'solid';
  render.dispatchEvent(new Event('change', { bubbles: true }));
  await wait();
  await wait();
  check(
    !label().hasAttribute('data-overflow') && getComputedStyle(label()).transform === 'none',
    'a fitting label stays stationary'
  );
  const oldWidth = render.clientWidth;
  render.value = 'cutout_smooth';
  render.dispatchEvent(new Event('change', { bubbles: true }));
  await wait();
  await wait();
  check(
    render.clientWidth === oldWidth && label().hasAttribute('data-overflow'),
    'changing to long text never grows the control'
  );
  for (const language of ['en', 'zh-Hant', 'zh-Hans']) {
    window.CubeBricks.config.set('application.language', language);
    await wait();
    await wait();
    check(
      label().textContent.trim() === render.selectedOptions[0].textContent.trim(),
      `selected label updates after switching to ${language}`
    );
  }
  const custom = document.createElement('select');
  custom.style.cssText = 'position:fixed;left:10px;top:200px;width:90px';
  custom.innerHTML = '<option>A</option><option>Much longer option with hidden tail</option>';
  document.body.append(custom);
  await wait();
  await wait();
  const selected = () => custom.querySelector('selectedcontent');
  check(
    selected() && !selected().hasAttribute('data-overflow'),
    'new dynamically inserted selects get a stationary fitting label'
  );
  custom.value = custom.options[1].value;
  await wait();
  await wait();
  check(selected().hasAttribute('data-overflow'), 'programmatic value changes update overflow without a change event');
  custom.style.width = `${selected().scrollWidth + 80}px`;
  await wait();
  await wait();
  check(!selected().hasAttribute('data-overflow'), 'resizing wide enough stops scrolling');
  custom.style.width = '90px';
  custom.innerHTML = '<option>Repopulated option with a long label</option>';
  await wait();
  await wait();
  check(
    custom.querySelectorAll(':scope > button').length === 1 && selected().hasAttribute('data-overflow'),
    'replacing options restores exactly one selected-content button'
  );
  const detail = document.createElement('div');
  detail.hidden = true;
  detail.append(custom);
  document.body.append(detail);
  await wait();
  detail.hidden = false;
  await wait();
  await wait();
  check(selected().hasAttribute('data-overflow'), 'showing a hidden panel refreshes overflow');
  custom.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
  await new Promise((resolve) => setTimeout(resolve, 220));
  custom.innerHTML = '<option>First</option><option>Second</option>';
  await wait();
  await wait();
  selected().dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true }));
  await wait();
  check(
    custom.selectedIndex === 1 && selected().textContent === 'Second',
    'wheel navigation works when pointing at the selected label'
  );
  detail.remove();
  await wait();
  document.body.append(custom);
  custom.style.width = `${selected().scrollWidth + 80}px`;
  await wait();
  await wait();
  check(
    !selected().hasAttribute('data-overflow') && custom.querySelectorAll(':scope > button').length === 1,
    'reattached controls resume observing sizes without duplicate labels'
  );
  custom.remove();
  const row = document.createElement('div');
  row.className = 'option-row';
  row.style.cssText = 'position:fixed;left:10px;top:250px;width:300px';
  row.innerHTML =
    '<span>Symmetry mode</span><select><option>XYZ mirror</option><option>Radial rotation</option><option>Mandala</option></select>';
  document.body.append(row);
  await wait();
  await wait();
  const auto = row.querySelector('select'),
    autoLabel = auto.querySelector('selectedcontent');
  const autoWidth = auto.clientWidth;
  check(
    autoWidth > 90 && autoLabel.parentElement.clientWidth >= autoLabel.scrollWidth,
    'auto-width inspector selects retain room for their label and arrow: ' +
      JSON.stringify({
        width: autoWidth,
        viewport: autoLabel.parentElement.clientWidth,
        label: autoLabel.scrollWidth,
        button: auto.querySelector('button').clientWidth,
        sizer: auto.querySelector('.select-label-sizer').getBoundingClientRect().toJSON()
      })
  );
  auto.options[1].textContent = 'Longer translated radial rotation';
  await wait();
  await wait();
  check(auto.clientWidth > autoWidth, 'changing an unselected option updates intrinsic picker width');
  row.remove();
  document.querySelector('[data-action="addCube"]').click();
  await wait();
  await wait();
  document.querySelector('[data-inspector-page="operators"]').click();
  document.querySelector('[data-action="addOperator"]').click();
  await wait();
  await wait();
  const symmetry = document.querySelector('[data-operator-field="mode"]');
  symmetry.value = 'mandala';
  symmetry.dispatchEvent(new Event('change', { bubbles: true }));
  await wait();
  await wait();
  for (const field of ['mode', 'distribution']) {
    const select = document.querySelector(`[data-operator-field="${field}"]`),
      text = select.querySelector('selectedcontent');
    check(
      select.clientWidth > 60 && text.parentElement.clientWidth >= text.scrollWidth - 1,
      `painting symmetry ${field} displays its text and arrow`
    );
  }
  return checks;
}

async function runSettingsChecks() {
  const wait = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const metrics = [];
  document.querySelector('[data-action="theme"]').click();
  for (const preset of ['violet', 'violet-blocks'])
    for (const mode of ['dark', 'light'])
      for (const scale of [50, 100, 120]) {
        document.querySelector('[data-settings-page="appearance"]').click();
        document.querySelector(`[data-preset="${preset}"]`).click();
        window.CubeBricks.config.set('application.theme-mode', mode);
        const size = document.querySelector('[data-theme-var="--ui-scale"]');
        size.value = scale;
        size.dispatchEvent(new Event('input', { bubbles: true }));
        for (const page of ['general', 'editing', 'viewport', 'snapping', 'appearance']) {
          document.querySelector(`[data-settings-page="${page}"]`).click();
          await wait();
          await wait();
          for (const select of [...document.querySelectorAll('#themeDialog select')].filter(
            (select) => select.getClientRects().length
          )) {
            const label = select.querySelector('selectedcontent'),
              viewport = label.parentElement;
            const range = document.createRange();
            range.selectNodeContents(label);
            const text = range.getBoundingClientRect(),
              control = select.getBoundingClientRect(),
              style = getComputedStyle(select);
            const top = control.top + parseFloat(style.borderTopWidth) + parseFloat(style.paddingTop);
            const bottom = control.bottom - parseFloat(style.borderBottomWidth) - parseFloat(style.paddingBottom);
            const id = select.id || select.dataset.configKey;
            if (text.top < top - 0.75 || text.bottom > bottom + 0.75)
              throw Error(
                `Text cropped in ${id}/${preset}/${mode}/${scale}%: text ${text.top}..${text.bottom}, content ${top}..${bottom}`
              );
            const expectedOverflow = text.width > viewport.clientWidth + 1;
            if (label.hasAttribute('data-overflow') !== expectedOverflow)
              throw Error(`Incorrect overflow in ${id}/${preset}/${mode}/${scale}%`);
            if (id === 'languageSelect' && (label.hasAttribute('data-overflow') || select.offsetWidth !== 145))
              throw Error(
                `Fitting language text must remain stationary at its original width: ${preset}/${mode}/${scale}%`
              );
            metrics.push({ id, preset, mode, scale, height: control.height });
          }
        }
      }
  document.querySelector('[data-settings-page="appearance"]').click();
  document.querySelector('[data-preset="violet"]').click();
  window.CubeBricks.config.set('application.theme-mode', 'dark');
  const size = document.querySelector('[data-theme-var="--ui-scale"]');
  size.value = 100;
  size.dispatchEvent(new Event('input', { bubbles: true }));
  document.querySelector('[data-settings-page="general"]').click();
  await wait();
  await wait();
  return metrics;
}

const directory = path.resolve(
  process.env.CUBEBRICKS_SELECT_LABEL_PROFILE ||
    require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'cubebricks-select-labels-'))
);
if (
  path.dirname(directory) !== path.resolve(os.tmpdir()) ||
  !path.basename(directory).startsWith('cubebricks-select-labels-')
)
  throw Error('Invalid test profile');
if (!process.versions.electron) {
  const env = { ...process.env, CUBEBRICKS_SELECT_LABEL_PROFILE: directory };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = require('node:child_process').spawn(
    require('electron'),
    ['--no-sandbox', __filename, ...process.argv.slice(2)],
    { env, windowsHide: true, stdio: 'inherit' }
  );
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
    console.error('Select label test timed out');
    app.exit(1);
  }, 45000);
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
      const result = await window.webContents.executeJavaScript(
        `(${runChecks.toString()})().catch(error => { throw new Error(error.stack); })`
      );
      const settings = await window.webContents.executeJavaScript(
        `(${runSettingsChecks.toString()})().catch(error => { throw new Error(error.stack); })`
      );
      if (process.argv.includes('--settings-capture')) {
        await new Promise((resolve) => setTimeout(resolve, 250));
        await fs.writeFile(
          path.resolve('.select-settings-preview.png'),
          (await window.webContents.capturePage()).toPNG()
        );
      }
      await window.webContents.executeJavaScript(`document.querySelector('#themeDialog').close()`);
      if (process.argv.includes('--capture'))
        await fs.writeFile(
          path.resolve('.select-scroll-preview.png'),
          (await window.webContents.capturePage()).toPNG()
        );
      await window.webContents.executeJavaScript(`document.querySelector('#minecraftRenderType').showPicker()`, true);
      if (
        !(await window.webContents.executeJavaScript(`document.querySelector('#minecraftRenderType').matches(':open')`))
      )
        throw Error('Styled picker did not open');
      const visibleOptions = await window.webContents.executeJavaScript(
        `getComputedStyle(document.querySelector('#minecraftRenderType option')).webkitTextFillColor !== 'rgba(0, 0, 0, 0)'`
      );
      if (!visibleOptions) throw Error('Picker options must remain visible');
      window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
      window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
      await new Promise((resolve) => setTimeout(resolve, 50));
      const rect = await window.webContents.executeJavaScript(
        `document.querySelector('#minecraftRenderType').getBoundingClientRect().toJSON()`
      );
      const point = {
        x: Math.round(rect.x + 10),
        y: Math.round(rect.y + rect.height / 2),
        button: 'left',
        clickCount: 1
      };
      window.webContents.sendInputEvent({ type: 'mouseDown', ...point });
      window.webContents.sendInputEvent({ type: 'mouseUp', ...point });
      await new Promise((resolve) => setTimeout(resolve, 50));
      if (
        !(await window.webContents.executeJavaScript(`document.querySelector('#minecraftRenderType').matches(':open')`))
      )
        throw Error('Clicking the scrolling label must still open its picker');
      console.log(
        `Select labels: ${result.length} interactions and ${settings.length} settings layouts passed; styled picker opens with the custom label.`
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
