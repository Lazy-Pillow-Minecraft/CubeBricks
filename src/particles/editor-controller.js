import {
  PARTICLE_PAGES,
  PARTICLE_FIELDS,
  ensureParticleEditorData,
  particleFieldVisible,
  updateParticleField
} from './editor-data.js';
import { ConfigKey, configRegistry, resolveUiLanguage, translateUiText } from '../common/config/app-config.js';
import { toSimplified } from '../common/i18n/simplified.js';
import { createMolangEditor } from '../screen/molang-editor/controller.js';
import { particleChoiceIcon } from './editor-icons.js';
import { ParticleEditorPreview } from './editor-preview.js';

export function createParticleEditor({ state, $, escapeHtml, snapshot, markDirty, toast, scheduleSceneRender }) {
  const tabs = $('#particlePageTabs'),
    content = $('#particlePageContent'),
    textureInput = $('#particleTextureInput');
  const playback = $('#particlePlayback'),
    playButton = $('#particlePlayPause');
  const preview = new ParticleEditorPreview({ onReady: scheduleSceneRender });
  const pages = new Map(),
    folds = new Set();
  let shownProject = null,
    editing = null,
    lastPlayback = null;
  const data = () => ensureParticleEditorData(state.project);
  const text = (pair) => {
    const language = resolveUiLanguage(configRegistry.get(ConfigKey.LANGUAGE));
    return language === 'zh-Hant' ? pair[0] : language === 'zh-Hans' ? toSimplified(pair[0]) : pair[1];
  };
  const esc = escapeHtml;
  const editor = createMolangEditor({
    root: content,
    escapeHtml,
    names: () => (state.mode === 'particle' ? data().curves.map((curve) => curve.name) : []),
    popupId: 'particle-molang-completions'
  });
  const pageId = () => pages.get(state.project.projectUuid) || 'setup';
  function beginEdit(key) {
    if (editing?.project === state.project && editing.key === key) return;
    snapshot('core.particle.settings');
    editing = { project: state.project, key };
  }
  function changed() {
    markDirty();
    preview.invalidate(state.project);
    scheduleSceneRender();
  }
  function updatePlayback() {
    const hidden = state.mode !== 'particle' || state.projectHomeActive;
    if (playback.hidden !== hidden) playback.hidden = hidden;
    if (playback.hidden) return;
    const playing = preview.playing(state.project);
    if (lastPlayback !== playing) {
      playButton.setAttribute('aria-pressed', String(playing));
      playButton
        .querySelector('span')
        .style.setProperty('--ui-icon', `url('assets/ui-icons/${playing ? 'pause' : 'play'}.svg')`);
      lastPlayback = playing;
    }
    const title = translateUiText(playing ? 'ui.pause' : 'ui.play');
    if (playButton.title !== title) {
      playButton.title = title;
      playButton.setAttribute('aria-label', title);
    }
  }
  function prepareScene() {
    preview.update(state.project, state.mode === 'particle' && !state.projectHomeActive);
    updatePlayback();
    if (!playback.hidden && preview.playing(state.project)) scheduleSceneRender();
  }
  playButton.addEventListener('click', () => {
    if (state.mode !== 'particle' || state.projectHomeActive) return;
    preview.toggle(state.project);
    updatePlayback();
  });
  function expression(attributes, multiline = false) {
    return `<div class="molang-editor"><pre data-molang-mirror aria-hidden="true" translate="no"></pre>${
      multiline
        ? `<textarea rows="2" data-molang-field data-molang-multiline data-molang-autosize ${attributes} spellcheck="false" maxlength="16384"></textarea>`
        : `<input type="text" data-molang-field ${attributes} spellcheck="false" maxlength="4096" />`
    }</div>`;
  }
  function fieldMarkup(field) {
    if (!particleFieldVisible(field, data().values)) return '';
    const label = esc(text(field.label)),
      attr = `data-particle-field="${field.id}" aria-label="${label}"`;
    let control;
    if (field.type === 'checkbox')
      return `<label class="particle-check"><input type="checkbox" ${attr} /><span>${label}</span></label>`;
    if (field.type === 'choices')
      return `<div class="particle-choices" role="group" aria-label="${label}">${field.options.map((option) => `<button type="button" data-particle-choice="${field.id}" data-value="${option.value}" aria-pressed="${data().values[field.id] === option.value}"><span class="particle-choice-mark">${particleChoiceIcon(option.value)}</span><span>${esc(text(option.label))}</span></button>`).join('')}</div>`;
    if (field.type === 'select') {
      const value = data().values[field.id],
        unknown = field.options.some((option) => option.value === value)
          ? ''
          : `<option value="${esc(value).replaceAll('"', '&quot;')}">${esc(value)}</option>`;
      control = `<select ${attr}>${unknown}${field.options.map((option) => `<option value="${option.value}">${esc(text(option.label))}</option>`).join('')}</select>`;
    } else if (field.type.startsWith('vector') || field.type === 'number2') {
      const count = field.value.length,
        numeric = field.type === 'number2';
      control = `<div class="particle-vector" style="--particle-vector-count:${count}">${field.value.map((value, axis) => `<label><span class="axis-${['x', 'y', 'z', 'w'][axis]}">${['X', 'Y', 'Z', 'W'][axis]}</span>${numeric ? `<input type="number" step="1" min="1" max="8192" ${attr} data-axis="${axis}" />` : expression(`${attr} data-axis="${axis}"`)}</label>`).join('')}</div>`;
    } else if (field.type === 'expression' || field.type === 'script')
      control = expression(attr, field.type === 'script');
    else if (field.type === 'multiline') control = `<textarea rows="3" ${attr} maxlength="16384"></textarea>`;
    else control = `<input type="${field.type}" ${attr} ${field.type === 'number' ? 'step="0.1" min="0"' : ''} />`;
    return `<div class="particle-field ${field.type === 'script' || field.type.startsWith('vector') ? 'particle-field-wide' : ''}"><label>${label}</label><div class="particle-field-control">${control}</div></div>`;
  }
  function collectionMarkup(kind) {
    if (kind === 'texture')
      return `<div class="particle-texture-preview checkerboard">${data().textureSource ? '<img id="particleTexturePreview" alt="" />' : ''}</div><div class="particle-inline-actions"><button type="button" data-particle-import-texture>${esc(text(['導入紋理', 'Import Texture']))}</button><button type="button" data-particle-clear-texture ${data().textureSource ? '' : 'disabled'}>${esc(text(['移除', 'Remove']))}</button></div>`;
    return `<div class="particle-entries">${data()
      [kind].map((row) => {
        const attr = (prop) => `data-particle-collection="${kind}" data-entry="${esc(row.id)}" data-prop="${prop}"`;
        const fields =
          kind === 'curves'
            ? `<label>${esc(text(['類型', 'Type']))}<select ${attr('type')}><option value="linear">${esc(text(['線性', 'Linear']))}</option><option value="catmull_rom">${esc(text(['樣條', 'Catmull-Rom']))}</option><option value="bezier">${esc(text(['貝塞爾', 'Bezier']))}</option></select></label><label>${esc(text(['輸入', 'Input']))}${expression(attr('input'))}</label><label>${esc(text(['範圍', 'Range']))}${expression(attr('range'))}</label><label>${esc(text(['節點數值', 'Node Values']))}<textarea rows="2" ${attr('nodes')}></textarea></label>`
            : `<label>${esc(text(['表達式', 'Expression']))}${expression(attr('expression'), true)}</label><label>${esc(text(['粒子效果', 'Particle Effect']))}<input type="text" ${attr('effect')} /></label><label>${esc(text(['聲音', 'Sound']))}<input type="text" ${attr('sound')} /></label>`;
        return `<article class="particle-entry"><div class="particle-entry-heading"><input type="text" ${attr('name')} aria-label="${esc(text(['名稱', 'Name']))}" /><button type="button" data-particle-remove="${kind}" data-entry="${esc(row.id)}" title="${esc(text(['刪除', 'Delete']))}">×</button></div>${fields}</article>`;
      })
      .join(
        ''
      )}</div><button type="button" class="particle-add-entry" data-particle-add="${kind}">＋ ${esc(text(kind === 'curves' ? ['新增曲線', 'Add Curve'] : ['新增事件', 'Add Event']))}</button>`;
  }
  function renderPage({ resetScroll = false } = {}) {
    const scroll = resetScroll ? 0 : content.scrollTop;
    editing = null;
    editor.hide();
    const page = PARTICLE_PAGES.find((page) => page.id === pageId()) || PARTICLE_PAGES[0];
    tabs.querySelectorAll('[data-particle-page]').forEach((button) => {
      const active = button.dataset.particlePage === page.id;
      button.classList.toggle('active', active);
      button.setAttribute('aria-selected', String(active));
      button.tabIndex = active ? 0 : -1;
    });
    content.setAttribute('aria-labelledby', `particle-tab-${page.id}`);
    content.innerHTML = `<h3>${esc(text(page.label))}</h3>${page.groups.map((group) => `<details data-particle-group="${group.id}" ${folds.has(group.id) ? '' : 'open'}><summary>${esc(text(group.label))}</summary><div class="particle-group-body">${group.fields.map(fieldMarkup).join('')}${group.collection ? collectionMarkup(group.collection) : ''}</div></details>`).join('')}`;
    for (const input of content.querySelectorAll('[data-particle-field]')) {
      const value = data().values[input.dataset.particleField];
      if (input.type === 'checkbox') input.checked = value === true;
      else input.value = input.dataset.axis === undefined ? value : value[input.dataset.axis];
    }
    for (const input of content.querySelectorAll('[data-particle-collection]'))
      input.value =
        data()[input.dataset.particleCollection].find((row) => row.id === input.dataset.entry)?.[input.dataset.prop] ??
        '';
    if ($('#particleTexturePreview')) $('#particleTexturePreview').src = data().textureSource;
    for (const input of content.querySelectorAll('[data-molang-field]')) editor.refresh(input);
    for (const detail of content.querySelectorAll('details'))
      detail.addEventListener('toggle', () => {
        if (detail.open) folds.delete(detail.dataset.particleGroup);
        else folds.add(detail.dataset.particleGroup);
      });
    content.scrollTop = scroll;
  }
  function refresh(force = false) {
    updatePlayback();
    if (state.project.formatId !== 'bedrock_particle') {
      shownProject = null;
      editor.hide();
      return;
    }
    if (!force && shownProject === state.project) return;
    shownProject = state.project;
    ensureParticleEditorData(state.project);
    tabs.innerHTML = PARTICLE_PAGES.map(
      (page) =>
        `<button type="button" id="particle-tab-${page.id}" role="tab" aria-controls="particlePageContent" data-particle-page="${page.id}" title="${esc(text(page.label))}" aria-label="${esc(text(page.label))}"><span class="ui-mask-icon" aria-hidden="true" style="--ui-icon:url('assets/ui-icons/${page.icon}.svg')"></span></button>`
    ).join('');
    renderPage({ resetScroll: true });
  }
  tabs.addEventListener('click', (event) => {
    const button = event.target.closest('[data-particle-page]');
    if (button) {
      pages.set(state.project.projectUuid, button.dataset.particlePage);
      renderPage({ resetScroll: true });
    }
  });
  tabs.addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    const index = PARTICLE_PAGES.findIndex((page) => page.id === pageId());
    pages.set(
      state.project.projectUuid,
      PARTICLE_PAGES[(index + (event.key === 'ArrowRight' ? 1 : -1) + PARTICLE_PAGES.length) % PARTICLE_PAGES.length].id
    );
    renderPage({ resetScroll: true });
    tabs.querySelector('.active')?.focus();
  });
  function writeInput(input) {
    if (state.mode !== 'particle') return;
    const id = input.dataset.particleField,
      kind = input.dataset.particleCollection;
    if (!id && !kind) return;
    const numeric = input.type === 'number';
    if (numeric && !Number.isFinite(input.valueAsNumber)) return;
    beginEdit(id || `${kind}:${input.dataset.entry}:${input.dataset.prop}`);
    if (id) {
      const value = input.type === 'checkbox' ? input.checked : numeric ? input.valueAsNumber : input.value;
      if (input.dataset.axis === undefined) updateParticleField(data(), id, value);
      else data().values[id][Number(input.dataset.axis)] = value;
    } else {
      const row = data()[kind].find((row) => row.id === input.dataset.entry);
      if (row) row[input.dataset.prop] = input.value;
    }
    changed();
  }
  content.addEventListener('input', (event) => {
    if (event.target.tagName !== 'SELECT' && event.target.type !== 'checkbox') writeInput(event.target);
  });
  content.addEventListener('change', (event) => {
    if (event.target.tagName === 'SELECT' || event.target.type === 'checkbox') writeInput(event.target);
    if (event.target.tagName === 'SELECT' && event.target.dataset.particleField) renderPage();
  });
  content.addEventListener('focusout', () => {
    editing = null;
  });
  content.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.hasAttribute('data-particle-import-texture')) return textureInput.click();
    if (button.hasAttribute('data-particle-clear-texture')) {
      beginEdit('texture');
      data().textureSource = null;
      data().values.texturePath = '';
      changed();
      renderPage();
      return;
    }
    if (button.dataset.particleChoice) {
      beginEdit(button.dataset.particleChoice);
      updateParticleField(data(), button.dataset.particleChoice, button.dataset.value);
      changed();
      renderPage();
      return;
    }
    const kind = button.dataset.particleAdd || button.dataset.particleRemove;
    if (!kind) return;
    beginEdit(kind);
    if (button.dataset.particleRemove) data()[kind] = data()[kind].filter((row) => row.id !== button.dataset.entry);
    else if (data()[kind].length < 256) {
      const used = new Set(data()[kind].map((row) => row.name));
      let index = 1;
      const prefix = kind === 'curves' ? 'variable.curve_' : 'event_';
      while (used.has(prefix + index)) index++;
      data()[kind].push(
        kind === 'curves'
          ? {
              id: crypto.randomUUID(),
              name: prefix + index,
              type: 'linear',
              input: 'variable.particle_age / variable.particle_lifetime',
              range: '1',
              nodes: '0, 1'
            }
          : { id: crypto.randomUUID(), name: prefix + index, expression: '', effect: '', sound: '' }
      );
    }
    changed();
    renderPage();
  });
  textureInput.addEventListener('change', () => {
    const file = textureInput.files[0],
      project = state.project;
    textureInput.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (state.project !== project || state.mode !== 'particle') return;
      beginEdit('texture');
      data().textureSource = String(reader.result);
      data().values.texturePath = `textures/particle/${file.name.replace(/\.[^.]+$/, '')}`;
      changed();
      renderPage();
    };
    reader.onerror = () => toast(text(['紋理讀取失敗', 'Could not load texture']));
    reader.readAsDataURL(file);
  });
  configRegistry.subscribe(ConfigKey.LANGUAGE, () => refresh(true));
  function forgetProject(projectUuid) {
    pages.delete(projectUuid);
    preview.forget(projectUuid);
    if (editing?.project.projectUuid === projectUuid) editing = null;
    if (shownProject?.projectUuid !== projectUuid) return;
    shownProject = null;
    editor.hide();
    content.replaceChildren();
  }
  return { refresh, prepareScene, preview, forgetProject };
}
