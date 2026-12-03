import { translateUiText } from '../../common/config/app-config.js';

export function createReferenceImageController({
  state,
  $,
  $$,
  escapeHtml,
  viewport,
  sceneRenderer,
  referenceImageInput,
  referenceImageLayer,
  referenceImageHint,
  snapshot,
  markDirty,
  toast,
  setPaintColor,
  updateToolOptions
}) {
  let referenceImageEditing = false;
  let referenceImageDrag = null;
  let referenceControlsProject = null;
  let referenceControlsKey = '';
  let referenceLayerProject = null;
  let referenceLayerKey = '';
  let referenceLayerSources = new Map();
  let referenceImportViewKey = 'general';
  const sampleCanvases = new WeakMap();

  function referenceViewKey() {
    return state.axisView || 'general';
  }

  function referenceImageStore() {
    state.project.referenceImages ||= { general: [], x: [], y: [], z: [] };
    for (const key of ['general', 'x', 'y', 'z']) {
      const stored = state.project.referenceImages[key];
      const records = Array.isArray(stored) ? stored : stored ? [stored] : [];
      for (const record of records) record.uid ||= `reference_${crypto.randomUUID().slice(0, 8)}`;
      state.project.referenceImages[key] = records;
    }
    return state.project.referenceImages;
  }

  function referenceImagesForView(key = referenceViewKey()) {
    return referenceImageStore()[key];
  }

  function currentReferenceImage(key = referenceViewKey()) {
    const records = referenceImagesForView(key);
    if (!records.length) {
      state.referenceImageSelection[key] = null;
      return null;
    }
    let record = records.find((entry) => entry.uid === state.referenceImageSelection[key]);
    if (!record) {
      record = records.at(-1);
      state.referenceImageSelection[key] = record.uid;
    }
    return record;
  }

  function axisReferenceBasis(axis) {
    if (axis === 'x') return { horizontal: [0, 0, -1], vertical: [0, 1, 0] };
    if (axis === 'y') return { horizontal: [1, 0, 0], vertical: [0, 0, -1] };
    return { horizontal: [1, 0, 0], vertical: [0, 1, 0] };
  }

  function referenceDefaultScale(record, key = referenceViewKey()) {
    if (key !== 'general') return 16 / Math.max(1, record.naturalWidth, record.naturalHeight);
    const width = Math.max(1, viewport.clientWidth * 0.68);
    const height = Math.max(1, viewport.clientHeight * 0.68);
    return Math.min(width / record.naturalWidth, height / record.naturalHeight);
  }

  function updateReferenceImageControls() {
    const key = referenceViewKey();
    const records = referenceImagesForView(key);
    const record = currentReferenceImage(key);
    const locked = state.project.referenceImagesLocked === true;
    const renderKey = JSON.stringify([
      key,
      record?.uid,
      referenceImageEditing,
      locked,
      records.map((entry) => [entry.uid, entry.name])
    ]);
    if (referenceControlsProject === state.project && referenceControlsKey === renderKey) return;
    referenceControlsProject = state.project;
    referenceControlsKey = renderKey;
    const labels = { general: '一般視圖參考圖', x: 'X 軸視圖參考圖', y: 'Y 軸視圖參考圖', z: 'Z 軸視圖參考圖' };
    $('#referenceImageViewLabel').textContent = labels[key];
    $('#referenceImageName').textContent = record
      ? `${record.name} · ${records.indexOf(record) + 1}/${records.length}`
      : '尚未導入';
    $('#referenceImageList').innerHTML = records.length
      ? records
          .map(
            (entry, index) =>
              `<button type="button" class="reference-image-entry ${entry === record ? 'active' : ''}" data-reference-select="${escapeHtml(entry.uid)}" title="${escapeHtml(entry.name)}"><span>${index + 1}</span><b>${escapeHtml(entry.name)}</b></button>`
          )
          .join('')
      : '<small class="reference-image-empty">這個視圖還沒有參考圖</small>';
    const control = $('[data-action="referenceImage"]');
    control.classList.toggle('active', records.length > 0);
    control.classList.toggle('editing', referenceImageEditing && Boolean(record));
    $$('[data-reference-action="edit"], [data-reference-action="reset"], [data-reference-action="remove"]').forEach(
      (button) => {
        button.disabled = !record || (locked && button.dataset.referenceAction !== 'remove');
      }
    );
    const editButton = $('[data-reference-action="edit"]');
    if (editButton) editButton.textContent = referenceImageEditing ? '結束調整' : '調整位置與尺寸';
    const lockButton = $('[data-reference-action="lock"]');
    lockButton.setAttribute('aria-pressed', String(locked));
    lockButton.classList.toggle('active', locked);
    lockButton.querySelector('use').setAttribute('href', locked ? '#icon-locked' : '#icon-unlocked');
    lockButton.querySelector('span').textContent = translateUiText(
      locked ? 'ui.unlock-reference-images' : 'ui.lock-reference-images'
    );
  }

  function setReferenceTransform(element, a, b, c, d, x, y) {
    element.style.transform = `matrix(${a},${b},${c},${d},${x},${y})`;
    // CSS filters are applied before the image's uniform screen transform.
    // Compensate for both image scale and axis-view camera zoom: one CSS px
    // of glow stays one screen px, including reflected negative-axis views.
    const screenScale = Math.max(0.000001, Math.hypot(a, b));
    element.style.setProperty('--reference-glow-radius', `${1 / screenScale}px`);
  }

  function applyReferenceImageTransform(element, record, key) {
    if (key === 'general') {
      const scale = record.scale;
      const x = viewport.clientWidth / 2 + record.offset[0] - (record.naturalWidth * scale) / 2;
      const y = viewport.clientHeight / 2 + record.offset[1] - (record.naturalHeight * scale) / 2;
      setReferenceTransform(element, scale, 0, 0, scale, x, y);
      return;
    }
    const basis = axisReferenceBasis(key);
    const origin = [0, 0, 0];
    const centerWorld = origin.map(
      (value, index) => value + basis.horizontal[index] * record.offset[0] + basis.vertical[index] * record.offset[1]
    );
    const center = sceneRenderer.projectPoint(centerWorld);
    const horizontal = sceneRenderer.projectPoint(basis.horizontal);
    const vertical = sceneRenderer.projectPoint(basis.vertical);
    const base = sceneRenderer.projectPoint(origin);
    const a = (horizontal.x - base.x) * record.scale;
    const b = (horizontal.y - base.y) * record.scale;
    const c = -(vertical.x - base.x) * record.scale;
    const d = -(vertical.y - base.y) * record.scale;
    const x = center.x - (a * record.naturalWidth) / 2 - (c * record.naturalHeight) / 2;
    const y = center.y - (b * record.naturalWidth) / 2 - (d * record.naturalHeight) / 2;
    setReferenceTransform(element, a, b, c, d, x, y);
  }

  function updateReferenceImageLayer() {
    if (state.project.referenceImagesLocked && referenceImageEditing) {
      referenceImageEditing = false;
      if (referenceImageDrag) endReferenceImageDrag(referenceImageDrag);
    }
    const key = referenceViewKey();
    const records = referenceImagesForView(key);
    const selected = currentReferenceImage(key);
    const emptyKey = records.length
      ? null
      : `empty:${key}:${referenceImageEditing}:${state.project.referenceImagesLocked}:${selected?.uid || ''}`;
    if (
      emptyKey &&
      referenceLayerProject === state.project &&
      referenceLayerKey === emptyKey &&
      referenceImageLayer.hidden
    )
      return;
    // General-view references are screen anchored. Camera orbit and pan do not
    // alter their transform, so avoid touching every image DOM node each frame.
    const generalKey =
      records.length && key === 'general'
        ? JSON.stringify([
            viewport.clientWidth,
            viewport.clientHeight,
            referenceImageEditing,
            state.project.referenceImagesLocked,
            selected?.uid,
            records.map((record) => [
              record.uid,
              record.naturalWidth,
              record.naturalHeight,
              record.scale,
              record.offset
            ])
          ])
        : null;
    if (
      generalKey &&
      referenceLayerProject === state.project &&
      referenceLayerKey === generalKey &&
      records.every((record) => referenceLayerSources.get(record.uid) === record.source)
    )
      return;
    referenceLayerProject = state.project;
    referenceLayerKey = emptyKey || generalKey;
    referenceLayerSources = new Map(records.map((record) => [record.uid, record.source]));
    if (!records.length) {
      if (!referenceImageLayer.hidden) {
        referenceImageLayer.hidden = true;
        referenceImageLayer.querySelectorAll('img').forEach((image) => image.remove());
      }
      updateReferenceImageControls();
      return;
    }
    referenceImageLayer.hidden = false;
    referenceImageLayer.classList.toggle('editing', referenceImageEditing && Boolean(selected));
    const existing = new Map(
      [...referenceImageLayer.querySelectorAll('img')].map((image) => [image.dataset.referenceUid, image])
    );
    const rendered = new Map();
    for (const record of records) {
      let image = existing.get(record.uid);
      if (!image) {
        image = document.createElement('img');
        image.dataset.referenceUid = record.uid;
        image.alt = record.name;
        image.draggable = false;
        referenceImageLayer.insertBefore(image, referenceImageHint);
      }
      existing.delete(record.uid);
      rendered.set(record.uid, image);
      if (image.getAttribute('src') !== record.source) image.src = record.source;
      if (image.width !== record.naturalWidth) image.width = record.naturalWidth;
      if (image.height !== record.naturalHeight) image.height = record.naturalHeight;
      image.classList.toggle('selected', record === selected);
      applyReferenceImageTransform(image, record, key);
    }
    existing.forEach((image) => image.remove());
    // Reorder only when the layer stack changes. Moving every image node on
    // every camera frame caused needless layout and paint work.
    let nextSibling = referenceImageHint;
    for (let index = records.length - 1; index >= 0; index--) {
      const image = rendered.get(records[index].uid);
      if (!image) continue;
      if (image.nextSibling !== nextSibling) referenceImageLayer.insertBefore(image, nextSibling);
      nextSibling = image;
    }
    updateReferenceImageControls();
  }

  function referenceImagePixelAt(clientX, clientY) {
    if (referenceImageLayer.hidden) return null;
    const rect = referenceImageLayer.getBoundingClientRect();
    const screenX = clientX - rect.left;
    const screenY = clientY - rect.top;
    // Last imported image is drawn on top. Invert its exact CSS transform so
    // axis views, negative-axis views and general-view zoom use the same picker.
    const images = [...referenceImageLayer.querySelectorAll('img')].reverse();
    for (const image of images) {
      if (!image.complete || !image.naturalWidth || !image.naturalHeight) continue;
      let position;
      try {
        position = new DOMMatrix(image.style.transform).inverse().transformPoint({ x: screenX, y: screenY });
      } catch {
        continue;
      }
      const x = Math.floor(position.x);
      const y = Math.floor(position.y);
      if (x < 0 || y < 0 || x >= image.naturalWidth || y >= image.naturalHeight) continue;
      let cached = sampleCanvases.get(image);
      if (!cached || cached.source !== image.src) {
        const canvas = document.createElement('canvas');
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) continue;
        context.drawImage(image, 0, 0);
        cached = { source: image.src, context };
        sampleCanvases.set(image, cached);
      }
      let pixel;
      try {
        pixel = cached.context.getImageData(x, y, 1, 1).data;
      } catch {
        continue;
      }
      if (!pixel[3]) continue;
      return { image, pixel };
    }
    return null;
  }

  function sampleReferenceImage(clientX, clientY) {
    const hit = referenceImagePixelAt(clientX, clientY);
    return hit
      ? `#${[hit.pixel[0], hit.pixel[1], hit.pixel[2]].map((value) => value.toString(16).padStart(2, '0')).join('')}`
      : null;
  }

  function referenceImageAt(clientX, clientY) {
    return referenceImagePixelAt(clientX, clientY)?.image || null;
  }

  function setReferenceImageEditing(value) {
    referenceImageEditing = Boolean(value && !state.project.referenceImagesLocked && currentReferenceImage());
    if (referenceImageDrag) endReferenceImageDrag(referenceImageDrag);
    referenceImageLayer.classList.remove('dragging');
    updateReferenceImageLayer();
    return referenceImageEditing;
  }

  function setReferenceImagesLocked(value) {
    const locked = Boolean(value);
    if (locked === (state.project.referenceImagesLocked === true)) return;
    snapshot('core.reference.lock');
    state.project.referenceImagesLocked = locked;
    markDirty();
    updateReferenceImageLayer();
  }

  function setReferenceImageMenu(open) {
    $('#referenceImageMenu').hidden = !open;
    $('[data-action="referenceImage"]').setAttribute('aria-expanded', String(open));
    if (open) updateReferenceImageControls();
  }

  function beginReferenceImageImport() {
    referenceImportViewKey = referenceViewKey();
    referenceImageInput.value = '';
    referenceImageInput.click();
    setReferenceImageMenu(false);
  }

  function resetReferenceImage() {
    const record = currentReferenceImage();
    if (!record || state.project.referenceImagesLocked) return;
    snapshot('core.reference.reset');
    record.offset = [0, 0];
    record.scale = referenceDefaultScale(record);
    markDirty();
    updateReferenceImageLayer();
  }

  function removeReferenceImage(uid = null) {
    const key = referenceViewKey();
    const records = referenceImagesForView(key);
    const record = uid ? records.find((entry) => entry.uid === uid) : currentReferenceImage(key);
    if (!record) return;
    snapshot('core.reference.remove');
    const index = records.indexOf(record);
    records.splice(index, 1);
    const next = records[Math.min(index, records.length - 1)] || null;
    state.referenceImageSelection[key] = next?.uid || null;
    if (!next) referenceImageEditing = false;
    markDirty();
    updateReferenceImageLayer();
  }

  function reorderReferenceImage(uid, position) {
    const records = referenceImagesForView();
    const index = records.findIndex((record) => record.uid === uid);
    if (index < 0) return;
    const next =
      position === 'up'
        ? Math.min(records.length - 1, index + 1)
        : position === 'down'
          ? Math.max(0, index - 1)
          : position === 'top'
            ? records.length - 1
            : 0;
    if (next === index) return;
    snapshot('core.reference.reorder');
    records.splice(next, 0, records.splice(index, 1)[0]);
    state.referenceImageSelection[referenceViewKey()] = uid;
    markDirty();
    updateReferenceImageLayer();
  }

  function readReferenceImageSource(source, name, key) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onerror = reject;
      image.onload = () => {
        const record = {
          uid: `reference_${crypto.randomUUID().slice(0, 8)}`,
          name,
          source,
          naturalWidth: Math.max(1, image.naturalWidth || image.width),
          naturalHeight: Math.max(1, image.naturalHeight || image.height),
          offset: [0, 0],
          scale: 1
        };
        record.scale = referenceDefaultScale(record, key);
        resolve(record);
      };
      image.src = source;
    });
  }

  function readReferenceImageFile(file, key) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = reject;
      reader.onload = () =>
        readReferenceImageSource(String(reader.result), file.name || 'reference.png', key).then(resolve, reject);
      reader.readAsDataURL(file);
    });
  }

  function addReferenceImageRecords(records, key) {
    snapshot('core.reference.add');
    referenceImagesForView(key).push(...records);
    state.referenceImageSelection[key] = records.at(-1).uid;
    referenceImageEditing = key === referenceViewKey() && !state.project.referenceImagesLocked;
    markDirty();
    updateReferenceImageLayer();
  }

  async function loadReferenceImageFiles(files, key) {
    if (!['general', 'x', 'y', 'z'].includes(key)) return;
    const candidates = [...(files || [])];
    if (!candidates.length) return;
    const settled = await Promise.allSettled(candidates.map((file) => readReferenceImageFile(file, key)));
    const records = settled.filter((result) => result.status === 'fulfilled').map((result) => result.value);
    if (!records.length) return toast('無法讀取這些參考圖');
    addReferenceImageRecords(records, key);
    if (settled.some((result) => result.status === 'rejected'))
      toast(`已導入 ${records.length} 張參考圖，部分檔案無法讀取`);
    else toast(`已導入${key === 'general' ? '一般視圖' : key.toUpperCase() + ' 軸視圖'}參考圖 · ${records.length} 張`);
  }

  async function addReferenceImageFromClipboard() {
    const key = referenceViewKey();
    const project = state.project;
    setReferenceImageMenu(false);
    try {
      let record;
      if (window.cubeBricksDesktop?.readClipboardImage) {
        const source = await window.cubeBricksDesktop.readClipboardImage();
        if (!source) return toast('剪切板中沒有圖片');
        record = await readReferenceImageSource(source, 'clipboard.png', key);
      } else if (navigator.clipboard?.read) {
        const items = await navigator.clipboard.read();
        const item = items.find((entry) => entry.types.some((type) => type.startsWith('image/')));
        if (!item) return toast('剪切板中沒有圖片');
        const type = item.types.find((value) => value.startsWith('image/'));
        const blob = await item.getType(type);
        record = await readReferenceImageFile(new File([blob], 'clipboard.png', { type }), key);
      } else return toast('目前無法讀取系統剪切板');
      if (state.project !== project) return;
      addReferenceImageRecords([record], key);
      toast('已從剪切板添加參考圖');
    } catch (error) {
      toast(`無法讀取剪切板圖片：${error.message}`);
    }
  }

  function referenceDragBasis() {
    if (!state.axisView) return null;
    const basis = axisReferenceBasis(state.axisView);
    const origin = sceneRenderer.projectPoint([0, 0, 0]);
    const horizontal = sceneRenderer.projectPoint(basis.horizontal);
    const vertical = sceneRenderer.projectPoint(basis.vertical);
    return {
      horizontal: [horizontal.x - origin.x, horizontal.y - origin.y],
      vertical: [vertical.x - origin.x, vertical.y - origin.y]
    };
  }

  function beginReferenceImageDrag(event) {
    if (state.mode === 'paint' && state.tool === 'eyedropper' && event.button === 0) {
      const color = sampleReferenceImage(event.clientX, event.clientY);
      if (color) {
        event.preventDefault();
        setPaintColor(color, true);
        updateToolOptions();
      }
      return;
    }
    if (!referenceImageEditing || state.project.referenceImagesLocked || ![0, 1].includes(event.button)) return;
    const image = referenceImageAt(event.clientX, event.clientY);
    if (!image) {
      if (event.button === 0) {
        event.preventDefault();
        event.stopPropagation();
        setReferenceImageEditing(false);
      }
      return;
    }
    selectReference(image.dataset.referenceUid);
    if (!currentReferenceImage()) return;
    event.preventDefault();
    event.stopPropagation();
    referenceImageLayer.setPointerCapture(event.pointerId);
    const record = currentReferenceImage();
    referenceImageDrag = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      offset: [...record.offset],
      uid: record.uid,
      key: referenceViewKey(),
      basis: referenceDragBasis(),
      snapshotTaken: false
    };
    referenceImageLayer.classList.add('dragging');
  }

  function moveReferenceImageDrag(event) {
    const drag = referenceImageDrag;
    if (
      !drag ||
      state.project.referenceImagesLocked ||
      drag.pointerId !== event.pointerId ||
      drag.key !== referenceViewKey()
    )
      return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.snapshotTaken && Math.hypot(dx, dy) < 0.5) return;
    if (!drag.snapshotTaken) {
      snapshot('core.reference.move');
      drag.snapshotTaken = true;
    }
    const record = currentReferenceImage();
    if (!record || record.uid !== drag.uid) return;
    if (!drag.basis) {
      record.offset = [drag.offset[0] + dx, drag.offset[1] + dy];
    } else {
      const [hx, hy] = drag.basis.horizontal;
      const [vx, vy] = drag.basis.vertical;
      const determinant = hx * vy - hy * vx;
      if (Math.abs(determinant) < 0.000001) return;
      const horizontalDelta = (dx * vy - dy * vx) / determinant;
      const verticalDelta = (hx * dy - hy * dx) / determinant;
      record.offset = [drag.offset[0] + horizontalDelta, drag.offset[1] + verticalDelta];
    }
    markDirty();
    updateReferenceImageLayer();
  }

  function endReferenceImageDrag(event) {
    if (!referenceImageDrag || referenceImageDrag.pointerId !== event.pointerId) return;
    if (referenceImageLayer.hasPointerCapture?.(event.pointerId))
      referenceImageLayer.releasePointerCapture(event.pointerId);
    referenceImageDrag = null;
    referenceImageLayer.classList.remove('dragging');
  }

  function scaleReferenceImage(event) {
    if (!referenceImageEditing || state.project.referenceImagesLocked) return;
    const record = currentReferenceImage();
    if (!record) return;
    event.preventDefault();
    snapshot('core.reference.scale');
    const factor = event.deltaY > 0 ? 0.9 : 1.1;
    record.scale = Math.max(0.00001, Math.min(100, record.scale * factor));
    markDirty();
    updateReferenceImageLayer();
  }
  function resetInteraction() {
    referenceImageEditing = false;
    if (referenceImageDrag) endReferenceImageDrag(referenceImageDrag);
  }

  function selectReference(uid) {
    if (!referenceImagesForView().some((record) => record.uid === uid)) return;
    state.referenceImageSelection[referenceViewKey()] = uid;
    updateReferenceImageLayer();
  }

  return {
    get editing() {
      return referenceImageEditing && !state.project.referenceImagesLocked;
    },
    get drag() {
      return referenceImageDrag;
    },
    get locked() {
      return state.project.referenceImagesLocked === true;
    },
    get importViewKey() {
      return referenceImportViewKey;
    },
    resetInteraction,
    selectReference,
    referenceViewKey,
    referenceImagesForView,
    referenceImageAt,
    updateReferenceImageLayer,
    sampleReferenceImage,
    setReferenceImageEditing,
    setReferenceImageMenu,
    beginReferenceImageImport,
    addReferenceImageFromClipboard,
    resetReferenceImage,
    removeReferenceImage,
    loadReferenceImageFiles,
    reorderReferenceImage,
    setReferenceImagesLocked,
    beginReferenceImageDrag,
    moveReferenceImageDrag,
    endReferenceImageDrag,
    scaleReferenceImage
  };
}
