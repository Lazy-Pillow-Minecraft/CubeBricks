// Native file drops and in-list sorting share drag events but have different
// owners. Only claim actual files; text-only drags remain with list sorting.
export function bindUvRemapFileDrop({ root, isBusy, loadRecord, addImages, sourceCount, message }) {
  const surface = root.closest('dialog') || root;
  surface.dataset.fileDropZone = 'uv-remap';
  let highlighted = null;
  const isFiles = (event) => Array.from(event.dataTransfer?.types || []).includes('Files');
  const highlight = (target) => {
    if (highlighted === target) return;
    highlighted?.classList.remove('is-file-drop-target');
    highlighted = target;
    highlighted?.classList.add('is-file-drop-target');
  };
  const clear = () => highlight(null);
  surface.addEventListener('dragover', (event) => {
    if (!isFiles(event)) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = isBusy() ? 'none' : 'copy';
    if (isBusy()) {
      clear();
      return;
    }
    const target =
      event.target.closest?.('[data-source-texture],[data-uv-preview-source]') ||
      root.querySelector('[data-uv-map-drop]');
    highlight(target);
  });
  surface.addEventListener('dragleave', (event) => {
    if (!surface.contains(event.relatedTarget)) clear();
  });
  surface.addEventListener('close', clear);
  surface.addEventListener('drop', async (event) => {
    if (!event.dataTransfer?.files?.length) return;
    event.preventDefault();
    event.stopPropagation();
    clear();
    if (isBusy()) return;
    const files = [...event.dataTransfer.files],
      maps = files.filter((file) => /\.cbuv$/i.test(file.name));
    const images = files.filter((file) => /\.png$/i.test(file.name));
    try {
      if (maps.length > 1) throw Error('ui.uv-remap-drop-one-record');
      if (maps.length && !(await loadRecord(maps[0]))) return;
      if (images.length) {
        // A freshly loaded record replaces the old groups. Do not retain a
        // previous record's hovered source when processing a mixed file drop.
        const target = maps.length ? null : event.target.closest?.('[data-source-texture],[data-uv-preview-source]');
        const uid = target?.dataset.sourceTexture || target?.dataset.uvPreviewSource;
        if (!uid && sourceCount() !== 1) throw Error('ui.uv-remap-drop-group');
        addImages(uid, images);
      } else if (!maps.length) throw Error('ui.uv-remap-drop-files');
    } catch (error) {
      message(error.message);
    }
  });
}
