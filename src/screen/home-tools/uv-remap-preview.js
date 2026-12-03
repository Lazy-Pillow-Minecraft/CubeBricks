import { translateUiText as t } from '../../common/config/app-config.js';
import { uvGradientColor, uvRemapPreviewLayout, uvPreviewSegments } from '../../texture/uv/uv-remap-preview.js';

const pause = () => new Promise((resolve) => setTimeout(resolve, 0));
const rgb = (color) => `rgb(${color.join(',')})`;

function strokeSegment(context, segment, frame, neutral) {
  const point = (p) => [frame.x + p[0] * frame.width, frame.y + p[1] * frame.height];
  const a = point(segment.start),
    b = point(segment.end);
  if (segment.sourceStart && segment.sourceEnd) {
    const gradient = context.createLinearGradient(...a, ...b);
    const c = segment.sourceStart,
      d = segment.sourceEnd;
    // Axis-aligned old UV edges are exactly linear. Diagonal edges sample
    // their actual positions in the original bilinear color field.
    const stops = Math.abs((d[0] - c[0]) * (d[1] - c[1])) < 1e-10 ? [0, 1] : [0, 0.25, 0.5, 0.75, 1];
    for (const amount of stops)
      gradient.addColorStop(amount, rgb(uvGradientColor(c.map((n, i) => n + (d[i] - n) * amount))));
    context.strokeStyle = gradient;
    context.setLineDash([]);
  } else {
    context.strokeStyle = neutral;
    context.setLineDash([4, 3]);
  }
  context.beginPath();
  context.moveTo(...a);
  context.lineTo(...b);
  context.stroke();
}

function segmentKey(segment) {
  const point = (value) => (value ? value.map((n) => Math.round(n * 100000)).join(',') : 'new');
  const a = `${point(segment.start)}:${point(segment.sourceStart)}`,
    b = `${point(segment.end)}:${point(segment.sourceEnd)}`;
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

export function createUvRemapPreview(root) {
  root.innerHTML = `<h4>${t('ui.uv-remap-preview')}</h4>
    <div class="uv-remap-comparison"><section><h5>${t('ui.uv-remap-preview-before')}</h5><div data-uv-preview-before></div></section>
    <section><h5>${t('ui.uv-remap-preview-after')}</h5><div data-uv-preview-after></div></section></div>`;
  root.hidden = true;
  let layout = null,
    epoch = 0,
    frame = null,
    drawing = false;
  const views = new Map();
  function schedule() {
    if (frame !== null || drawing) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      void drawPending();
    });
  }
  const visibility = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const view = views.get(entry.target);
        if (view) view.visible = entry.isIntersecting;
      }
      schedule();
    },
    { root: root.closest('.home-tools-content'), rootMargin: '80px' }
  );
  const resize = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const view = views.get(entry.target);
      if (view) {
        view.revision++;
        view.dirty = true;
      }
    }
    schedule();
  });
  async function draw(view, generation) {
    const { canvas } = view,
      revision = view.revision;
    const width = canvas.clientWidth,
      height = canvas.clientHeight;
    if (!width || !height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    const context = canvas.getContext('2d');
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    const style = getComputedStyle(canvas),
      neutral = style.color;
    const ratio = (view.texture.pixelWidth || view.texture.width) / (view.texture.pixelHeight || view.texture.height);
    const frameWidth = Math.min(width - 20, (height - 20) * ratio),
      frameHeight = frameWidth / ratio;
    const box = { x: (width - frameWidth) / 2, y: (height - frameHeight) / 2, width: frameWidth, height: frameHeight };
    context.lineWidth = 1.4;
    context.lineCap = 'butt';
    if (view.side === 'before') {
      const corners = [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1]
      ];
      for (let i = 0; i < 4; i++) {
        const start = corners[i],
          end = corners[(i + 1) % 4];
        strokeSegment(context, { start, end, sourceStart: start, sourceEnd: end }, box, neutral);
      }
    } else {
      context.strokeStyle = neutral;
      context.globalAlpha = 0.45;
      context.strokeRect(box.x, box.y, box.width, box.height);
      context.globalAlpha = 1;
    }
    const seen = new Set();
    let startTime = performance.now(),
      processed = 0;
    for (const mapping of view.mappings) {
      const face = mapping[view.side],
        sourceFace = mapping.before;
      const sourceTexture = sourceFace && layout.sources.get(sourceFace.textureUid)?.texture;
      for (const segment of uvPreviewSegments(face, view.texture, sourceFace || null, sourceTexture || null)) {
        const key = segmentKey(segment);
        if (!seen.has(key)) {
          if (seen.size < 50000) seen.add(key);
          strokeSegment(context, segment, box, neutral);
        }
        if (++processed % 128 === 0 && performance.now() - startTime > 6) {
          await pause();
          if (epoch !== generation || view.revision !== revision || !view.visible) return;
          startTime = performance.now();
        }
      }
      if (++processed % 128 === 0 && performance.now() - startTime > 6) {
        await pause();
        if (epoch !== generation || view.revision !== revision || !view.visible) return;
        startTime = performance.now();
      }
    }
    if (epoch === generation && view.revision === revision) {
      view.dirty = false;
      canvas.dataset.uvPreviewDrawn = 'true';
    }
  }
  async function drawPending() {
    drawing = true;
    const generation = epoch;
    try {
      for (const view of views.values()) {
        if (epoch !== generation) break;
        if (view.visible && view.dirty) await draw(view, generation);
      }
    } finally {
      drawing = false;
      if (
        [...views.values()].some(
          (view) => view.visible && view.dirty && view.canvas.clientWidth > 0 && view.canvas.clientHeight > 0
        )
      )
        schedule();
    }
  }
  function setRecord(record) {
    epoch++;
    visibility.disconnect();
    resize.disconnect();
    for (const canvas of views.keys()) canvas.width = canvas.height = 0;
    views.clear();
    layout = uvRemapPreviewLayout(record);
    root.hidden = false;
    for (const side of ['before', 'after']) {
      const column = root.querySelector(`[data-uv-preview-${side}]`);
      column.replaceChildren();
      for (const descriptor of layout[side]) {
        const card = document.createElement('figure'),
          title = document.createElement('figcaption'),
          canvas = document.createElement('canvas');
        title.textContent = `${descriptor.texture.name} · ${descriptor.texture.pixelWidth || descriptor.texture.width} × ${descriptor.texture.pixelHeight || descriptor.texture.height}`;
        title.setAttribute('translate', 'no');
        canvas.dataset.uvPreviewSide = side;
        canvas.dataset.uvPreviewTexture = descriptor.texture.uid;
        canvas.setAttribute('role', 'img');
        canvas.setAttribute('aria-label', t(`ui.uv-remap-preview-${side}`));
        card.className = 'uv-remap-preview-card';
        if (side === 'before') card.dataset.uvPreviewSource = descriptor.texture.uid;
        card.append(title, canvas);
        column.append(card);
        views.set(canvas, { ...descriptor, canvas, revision: 0, visible: false, dirty: true });
        visibility.observe(canvas);
        resize.observe(canvas);
      }
    }
  }
  return { setRecord };
}
