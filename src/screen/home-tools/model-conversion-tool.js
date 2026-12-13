import { translateUiText as t } from '../../common/config/app-config.js';
import { CubeBricksProject, importBlockbench } from '../../model.js';
import { loadRaster, normalizeTextureLayers } from '../../common/core/texture-features.js';
import { splitTextureAnimation } from '../../texture/assets/animation-import.js';
import { createBakedBlockbenchExport } from '../../texture/export/export-bake.js';

function message(error) {
  return t(error.message.replace(/^Error invoking remote method '[^']+': Error: /, ''));
}

async function convert({ data, textureAssets }, target, serializeCbmodel) {
  for (const asset of textureAssets) {
    asset.layers = normalizeTextureLayers(asset);
    if (asset.animationMetadata && !asset.animation) {
      const image = await loadRaster(asset.source);
      Object.assign(asset, splitTextureAnimation(image, asset.animationMetadata, new Map()));
    }
    delete asset.animationMetadata;
  }
  if (target === 'cbmodel') {
    const unsupported = data.elements.find((item) => item.type && !['cube', 'locator'].includes(item.type));
    if (unsupported) throw Error(`${t('ui.model-convert-unsupported-element')} ${unsupported.type}`);
    return serializeCbmodel(textureAssets, importBlockbench(data), data.textureGroups || [], { compact: true });
  }
  const project = new CubeBricksProject(data);
  if (['image', 'bedrock_particle'].includes(project.formatId)) throw Error('ui.model-convert-unsupported-project');
  return JSON.stringify(await createBakedBlockbenchExport(project, textureAssets), null, 2);
}

export function createModelConversionTool(root, { getShapePacksReady, serializeCbmodel }) {
  const desktop = window.cubeBricksDesktop;
  const supported = Boolean(desktop?.beginModelConversion);
  root.innerHTML = `<div class="uv-remap-file-row" data-model-convert-drop>
    <button type="button" data-model-convert-pick>${t('ui.model-convert-pick')}</button>
    <span class="uv-remap-drop-hint">${t('ui.model-convert-drop')}</span>
    <input type="file" accept=".cbmodel,.bbmodel" multiple hidden>
  </div>
  <ol class="model-conversion-list" aria-label="${t('ui.model-convert-title')}"></ol>
  <div class="uv-remap-footer">
    <button type="button" data-model-convert-run>${t('ui.model-convert-run')}</button>
    <button type="button" data-model-convert-stop hidden>${t('ui.uv-remap-cancel')}</button>
    <progress value="0" max="1" hidden></progress>
    <span role="status"></span>
  </div>`;
  const $ = (selector) => root.querySelector(selector);
  const list = $('ol');
  const chooser = $('input');
  const picker = $('[data-model-convert-pick]');
  const dropTarget = $('[data-model-convert-drop]');
  const runButton = $('[data-model-convert-run]');
  const stopButton = $('[data-model-convert-stop]');
  const progress = $('progress');
  const status = $('[role="status"]');
  const entries = new Map();
  let busy = false;
  let canceled = false;

  function refresh() {
    picker.disabled = !supported || busy;
    runButton.disabled = !supported || busy || !entries.size;
    stopButton.hidden = !busy;
    for (const { remove } of entries.values()) remove.disabled = busy;
  }

  function appendFiles(files) {
    status.textContent = '';
    for (const file of files) {
      const path = desktop.getPathForFile(file);
      if (!path || !/\.(cbmodel|bbmodel)$/i.test(file.name)) {
        status.textContent = t('ui.model-convert-invalid-inputs');
        continue;
      }
      const key = desktop.platform === 'win32' ? path.toLowerCase() : path;
      if (entries.has(key)) continue;
      const target = /\.cbmodel$/i.test(file.name) ? 'bbmodel' : 'cbmodel';
      const row = document.createElement('li');
      const name = document.createElement('span');
      name.translate = false;
      name.textContent = file.name;
      const output = document.createElement('small');
      output.textContent = `→ .${target}`;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.title = t('ui.remove');
      remove.textContent = '×';
      remove.onclick = () => {
        entries.delete(key);
        row.remove();
        refresh();
      };
      row.append(name, remove, output);
      list.append(row);
      entries.set(key, { path, target, output, remove });
    }
    refresh();
  }

  async function run() {
    if (busy || !entries.size) return;
    const inputs = [...entries.values()];
    busy = true;
    canceled = false;
    status.textContent = '';
    refresh();
    let job;
    let succeeded = 0;
    let failed = 0;
    try {
      job = await desktop.beginModelConversion(inputs.map(({ path }) => path));
      if (!job || canceled) return;
      await getShapePacksReady();
      progress.max = inputs.length;
      progress.value = 0;
      progress.hidden = false;
      for (const entry of inputs) {
        entry.output.textContent = `→ .${entry.target}`;
        entry.output.classList.remove('is-error');
      }
      for (const [index, entry] of inputs.entries()) {
        if (canceled) break;
        status.textContent = `${t('ui.uv-remap-processing')} ${index + 1} / ${inputs.length}`;
        try {
          const input = await desktop.readModelConversionInput(job.id, index);
          if (canceled) break;
          const content = await convert(input, entry.target, serializeCbmodel);
          if (canceled) break;
          const outputName = await desktop.writeModelConversionOutput(job.id, index, content);
          entry.output.textContent = `→ ${outputName}`;
          succeeded++;
        } catch (error) {
          entry.output.textContent = message(error);
          entry.output.classList.add('is-error');
          failed++;
        }
        progress.value = index + 1;
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      status.textContent = `${t(canceled ? 'ui.uv-remap-canceled' : 'ui.done')} · ${succeeded} / ${inputs.length}${failed ? ` · ${t('ui.model-convert-failed')} ${failed}` : ''} · ${job.directory}`;
    } catch (error) {
      status.textContent = message(error);
    } finally {
      if (job) await desktop.endModelConversion(job.id).catch(() => {});
      busy = false;
      refresh();
    }
  }

  picker.onclick = () => chooser.click();
  chooser.onchange = () => {
    if (supported && !busy) appendFiles(chooser.files);
    chooser.value = '';
  };
  runButton.onclick = run;
  const cancel = () => {
    canceled = true;
    dropTarget.classList.remove('is-file-drop-target');
  };
  stopButton.onclick = cancel;
  const surface = root.closest('dialog');
  surface.addEventListener('dragover', (event) => {
    if (root.hidden || !Array.from(event.dataTransfer.types).includes('Files')) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = supported && !busy ? 'copy' : 'none';
    dropTarget.classList.toggle('is-file-drop-target', supported && !busy);
  });
  surface.addEventListener('dragleave', (event) => {
    if (!surface.contains(event.relatedTarget)) dropTarget.classList.remove('is-file-drop-target');
  });
  surface.addEventListener('drop', (event) => {
    if (root.hidden || !event.dataTransfer.files.length) return;
    event.preventDefault();
    event.stopPropagation();
    dropTarget.classList.remove('is-file-drop-target');
    if (supported && !busy) appendFiles(event.dataTransfer.files);
  });
  if (!supported) status.textContent = t('ui.uv-remap-desktop-only');
  refresh();
  return { cancel };
}
