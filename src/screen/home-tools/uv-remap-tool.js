import { translateUiText as t } from '../../common/config/app-config.js';
import { parseUvRemap, uvRemapSources, uvRemapTargets, uvRemapBatches } from '../../texture/uv/uv-remap-raster.js';
import { bindUvRemapFileDrop } from './uv-remap-drop.js';
import { createUvRemapPreview } from './uv-remap-preview.js';

const pause = () => new Promise((resolve) => setTimeout(resolve, 0));
function imagePixels(file) {
  return new Promise((resolve, reject) => {
    const image = new Image(),
      url = URL.createObjectURL(file);
    image.onload = () => {
      URL.revokeObjectURL(url);
      const canvas = document.createElement('canvas');
      try {
        if (image.width > 16384 || image.height > 16384 || image.width * image.height > 64000000)
          throw Error('ui.uv-remap-too-large');
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        context.drawImage(image, 0, 0);
        resolve(context.getImageData(0, 0, canvas.width, canvas.height));
      } catch (error) {
        reject(error);
      } finally {
        canvas.width = canvas.height = 0;
      }
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(Error('ui.uv-remap-image-error'));
    };
    image.src = url;
  });
}

export function createUvRemapTool(root) {
  root.innerHTML = `<h3>${t('ui.uv-remap-batch')}</h3><p class="muted">${t('ui.uv-remap-intro')}</p>
    <div class="uv-remap-file-row" data-uv-map-drop><button type="button" data-uv-map-pick>${t('ui.uv-remap-open')}</button>
    <span data-uv-map-name translate="no"></span><span class="uv-remap-drop-hint">${t('ui.uv-remap-drop-record')}</span><input type="file" data-uv-map-file accept=".cbuv" hidden></div>
    <p data-uv-map-summary role="status"></p><section class="uv-remap-preview" data-uv-comparison hidden></section>
    <p class="muted">${t('ui.uv-remap-pairing')}</p>
    <div class="uv-remap-source-groups" data-uv-source-groups></div>
    <p class="muted">${t('ui.uv-remap-added-info')}</p>
    <div class="uv-remap-footer"><button type="button" data-uv-map-run disabled>${t('ui.uv-remap-run')}</button>
    <button type="button" data-uv-map-cancel hidden>${t('ui.uv-remap-cancel')}</button>
    <progress data-uv-map-progress value="0" max="1" hidden></progress><span data-uv-map-status role="status"></span></div>`;
  const $ = (selector) => root.querySelector(selector),
    groupsElement = $('[data-uv-source-groups]');
  const runButton = $('[data-uv-map-run]'),
    cancelButton = $('[data-uv-map-cancel]'),
    progress = $('[data-uv-map-progress]');
  const status = $('[data-uv-map-status]');
  const preview = createUvRemapPreview($('[data-uv-comparison]'));
  let record = null,
    groups = [],
    busy = false,
    cancel = null,
    generation = 0;
  const count = () => uvRemapBatches(groups.map((group) => group.files)).length;
  function refresh() {
    runButton.disabled = busy || !record || !count();
    cancelButton.hidden = !busy;
    $('[data-uv-map-pick]').disabled = busy;
    for (const input of groupsElement.querySelectorAll('input,button')) input.disabled = busy;
  }
  function fileList(group, list) {
    list.replaceChildren();
    let dragging = null,
      dropIndex = null;
    group.files.forEach((file, index) => {
      const row = document.createElement('li'),
        label = document.createElement('span'),
        remove = document.createElement('button');
      row.draggable = !busy;
      row.dataset.index = index;
      label.textContent = `${index + 1}. ${file.name}`;
      label.setAttribute('translate', 'no');
      remove.textContent = '×';
      remove.type = 'button';
      remove.title = t('ui.uv-remap-remove-input');
      remove.onclick = () => {
        group.files.splice(index, 1);
        fileList(group, list);
        refresh();
      };
      row.append(label, remove);
      list.append(row);
      row.addEventListener('dragstart', (event) => {
        if (busy) return event.preventDefault();
        dragging = index;
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', file.name);
      });
    });
    list.ondragover = (event) => {
      if (dragging === null || Array.from(event.dataTransfer?.types || []).includes('Files')) return;
      event.preventDefault();
      const rows = [...list.children];
      dropIndex = rows.findIndex((row) => event.clientY < row.getBoundingClientRect().top + row.offsetHeight / 2);
      if (dropIndex < 0) dropIndex = rows.length;
      rows.forEach((row, index) => row.classList.toggle('is-drop-before', index === dropIndex));
      list.classList.toggle('is-drop-end', dropIndex === rows.length);
    };
    list.ondrop = (event) => {
      if (dragging === null || Array.from(event.dataTransfer?.types || []).includes('Files')) return;
      event.preventDefault();
      const [file] = group.files.splice(dragging, 1);
      group.files.splice(Math.max(0, (dropIndex ?? group.files.length) - (dropIndex > dragging ? 1 : 0)), 0, file);
      dragging = null;
      fileList(group, list);
      refresh();
    };
    list.ondragend = () => {
      dragging = null;
      fileList(group, list);
    };
  }
  function showGroups() {
    groupsElement.replaceChildren();
    for (const group of groups) {
      const section = document.createElement('section'),
        heading = document.createElement('h4');
      heading.textContent = `${group.texture.name} · ${group.texture.width} × ${group.texture.height}`;
      heading.setAttribute('translate', 'no');
      const button = document.createElement('button'),
        input = document.createElement('input'),
        list = document.createElement('ol');
      button.type = 'button';
      button.textContent = t('ui.uv-remap-input-images');
      input.type = 'file';
      input.accept = '.png,image/png';
      input.multiple = true;
      input.hidden = true;
      button.onclick = () => input.click();
      input.onchange = () => {
        if (busy) return;
        group.files = [...input.files];
        group.cachedFile = null;
        group.raster = null;
        fileList(group, list);
        refresh();
      };
      section.className = 'uv-remap-source-group';
      section.dataset.sourceTexture = group.texture.uid;
      const hint = document.createElement('p');
      hint.className = 'uv-remap-drop-hint';
      hint.textContent = t('ui.uv-remap-drop-images');
      section.append(heading, button, input, hint, list);
      group.list = list;
      groupsElement.append(section);
    }
    refresh();
  }
  $('[data-uv-map-pick]').onclick = () => $('[data-uv-map-file]').click();
  async function setRecord(value, name = '') {
    if (busy) return;
    record = parseUvRemap(value);
    groups = uvRemapSources(record).map((texture) => ({ texture, files: [], cachedFile: null, raster: null }));
    $('[data-uv-map-name]').textContent = name;
    $('[data-uv-map-summary]').textContent =
      `${t('ui.uv-remap-changes')}: ${record.changes.length} · ${t('ui.uv-remap-added')}: ${record.added.length} · ${t('ui.uv-remap-removed')}: ${record.removed.length}`;
    status.textContent = groups.length ? '' : t('ui.uv-remap-no-source');
    preview.setRecord(record);
    showGroups();
  }
  async function loadRecordFile(file) {
    const revision = ++generation;
    if (!file || busy) return false;
    if (file.size > 128 * 1024 * 1024) throw Error('ui.uv-remap-invalid');
    const text = await file.text();
    if (revision !== generation || busy) return false;
    await setRecord(text, file.name);
    return true;
  }
  $('[data-uv-map-file]').onchange = async (event) => {
    try {
      await loadRecordFile(event.target.files[0]);
    } catch (error) {
      status.textContent = t(error.message);
    }
  };
  bindUvRemapFileDrop({
    root,
    isBusy: () => busy,
    loadRecord: loadRecordFile,
    sourceCount: () => groups.length,
    message: (key) => {
      status.textContent = t(key);
    },
    addImages: (uid, files) => {
      const group = uid ? groups.find((group) => group.texture.uid === uid) : groups.length === 1 ? groups[0] : null;
      if (!group) throw Error('ui.uv-remap-drop-group');
      group.files.push(...files);
      fileList(group, group.list);
      status.textContent = `${t('ui.uv-remap-inputs-added')} · ${group.texture.name} · ${group.files.length}`;
      refresh();
    }
  });
  async function run() {
    const batches = uvRemapBatches(groups.map((group) => group.files));
    const desktop = window.cubeBricksDesktop;
    if (busy || !record || !batches.length) return;
    if (!desktop?.beginUvRemapExport) {
      status.textContent = t('ui.uv-remap-desktop-only');
      return;
    }
    busy = true;
    refresh();
    let exportJob = null,
      canceled = false,
      worker = null,
      rejectPending = null,
      total = 0;
    cancel = () => {
      canceled = true;
      worker?.terminate();
      rejectPending?.(Error('ui.uv-remap-canceled'));
    };
    try {
      exportJob = await desktop.beginUvRemapExport();
      if (!exportJob || canceled) return;
      worker = new Worker(new URL('./uv-remap-worker.js', import.meta.url), { type: 'module' });
      worker.postMessage({ record });
      const targets = uvRemapTargets(record);
      progress.hidden = false;
      progress.max = batches.length * targets.length;
      progress.value = 0;
      const render = (job) =>
        new Promise((resolve, reject) => {
          const timeout = setTimeout(() => {
            worker.terminate();
            reject(Error('ui.uv-remap-worker-timeout'));
          }, 120000);
          rejectPending = (error) => {
            clearTimeout(timeout);
            rejectPending = null;
            reject(error);
          };
          worker.onmessage = ({ data }) => {
            clearTimeout(timeout);
            rejectPending = null;
            data.error ? reject(Error(data.error)) : resolve(data.destination);
          };
          worker.onerror = (event) => {
            clearTimeout(timeout);
            rejectPending = null;
            reject(Error(event.message));
          };
          try {
            worker.postMessage(job);
          } catch (error) {
            clearTimeout(timeout);
            rejectPending = null;
            reject(error);
          }
        });
      for (const [index, batch] of batches.entries()) {
        if (canceled) break;
        const sources = [];
        for (let sourceIndex = 0; sourceIndex < groups.length; sourceIndex++) {
          const group = groups[sourceIndex],
            file = batch[sourceIndex];
          if (group.cachedFile !== file) {
            group.raster = await imagePixels(file);
            group.cachedFile = file;
          }
          sources.push({
            uid: group.texture.uid,
            width: group.raster.width,
            height: group.raster.height,
            data: group.raster.data
          });
        }
        const scaleX = Math.max(
          ...sources.map((source, i) => source.width / (groups[i].texture.pixelWidth || groups[i].texture.width))
        );
        const scaleY = Math.max(
          ...sources.map((source, i) => source.height / (groups[i].texture.pixelHeight || groups[i].texture.height))
        );
        for (const target of targets) {
          if (canceled) break;
          const width = Math.max(1, Math.round((target.pixelWidth || target.width) * scaleX));
          const height = Math.max(1, Math.round((target.pixelHeight || target.height) * scaleY));
          status.textContent = `${t('ui.uv-remap-processing')} ${index + 1} / ${batches.length}`;
          const result = await render({ width, height, targetUid: target.uid, sources });
          if (canceled) break;
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          canvas.getContext('2d').putImageData(new ImageData(result.data, width, height), 0, 0);
          const stem = batch[0].name.replace(/\.png$/i, '');
          const name = `${stem}-repacked${batches.length > 1 ? `-${index + 1}` : ''}${targets.length > 1 ? `-${target.name.replace(/\.png$/i, '')}` : ''}.png`;
          await desktop.writeUvRemapImage({ id: exportJob.id, name, dataUrl: canvas.toDataURL('image/png') });
          canvas.width = canvas.height = 0;
          total++;
          progress.value = total;
          await pause();
        }
      }
      status.textContent = `${t(canceled ? 'ui.uv-remap-canceled' : 'ui.uv-remap-done')} · ${total} · ${exportJob.directory}`;
    } catch (error) {
      status.textContent = t(error.message);
    } finally {
      worker?.terminate();
      cancel = null;
      if (exportJob) await desktop.endUvRemapExport(exportJob.id).catch(() => {});
      busy = false;
      progress.hidden = true;
      refresh();
    }
  }
  runButton.onclick = () => {
    void run();
  };
  cancelButton.onclick = () => cancel?.();
  return {
    setRecord,
    run,
    cancel: () => cancel?.(),
    get busy() {
      return busy;
    }
  };
}
