const SELECT = 'select:not([multiple]):not([size])';

// A clipped selectedcontent keeps the picker arrow stationary. Only overflow
// animates; resize notifications also cover translated text and hidden panels.
export function bindSelectLabels(doc = document) {
  const win = doc.defaultView;
  if (!win.CSS.supports('appearance', 'base-select')) return () => {};
  const entries = new Map(),
    targets = new WeakMap();
  function syncIntrinsicSize(select, button) {
    let sizer = button.querySelector('.select-label-sizer');
    if (!sizer) {
      sizer = doc.createElement('span');
      sizer.className = 'select-label-sizer';
      sizer.setAttribute('aria-hidden', 'true');
      button.prepend(sizer);
    }
    // The visible scrolling label is absolute. Keep the widest option in
    // intrinsic sizing so an auto-width picker cannot collapse to its padding.
    const text = [...select.options].map((option) => option.label).join('\n');
    if (sizer.textContent !== text) sizer.textContent = text;
  }
  const dirty = new Set();
  let resizeFrame = null;
  const resize = new win.ResizeObserver((changes) => {
    for (const change of changes) if (targets.has(change.target)) dirty.add(targets.get(change.target));
    if (resizeFrame !== null) return;
    resizeFrame = win.requestAnimationFrame(refreshLabels);
  });
  function refreshLabels() {
    resizeFrame = null;
    for (const { select, label } of dirty) {
      if (!select.isConnected) continue;
      const style = win.getComputedStyle(select),
        icon = win.getComputedStyle(select, '::picker-icon');
      const left = parseFloat(style.paddingInlineStart) || 0,
        right = parseFloat(style.paddingInlineEnd) || 0;
      const reserved = (parseFloat(icon.width) || 8) + (parseFloat(style.columnGap) || 0);
      select.style.setProperty('--select-label-reserved', `${reserved}px`);
      select.style.setProperty('--select-label-left', `${left}px`);
      select.style.setProperty('--select-label-right', `${right + reserved}px`);
      select.style.setProperty('--select-label-arrow-inset', `${right}px`);
      const available = select.clientWidth - left - right - reserved;
      const distance = Math.max(0, label.scrollWidth - available);
      if (distance > 1 && available > 0) {
        label.style.setProperty('--select-label-travel', `${-distance}px`);
        label.style.setProperty('--select-label-duration', `${Math.max(3, distance / 25 + 1.5)}s`);
        label.setAttribute('data-overflow', '');
      } else {
        label.removeAttribute('data-overflow');
        label.style.removeProperty('--select-label-travel');
        label.style.removeProperty('--select-label-duration');
      }
    }
    dirty.clear();
  }
  function release(select) {
    const entry = entries.get(select);
    if (!entry) return;
    entry.options.disconnect();
    resize.unobserve(select);
    resize.unobserve(entry.label);
    entries.delete(select);
  }
  function decorate(select) {
    if (!select.matches(SELECT) || !select.isConnected) return;
    const current = entries.get(select);
    if (current) {
      if (current.button.parentElement === select) return;
      // Reuse the native selectedcontent association when options are rebuilt.
      if (!select.querySelector(':scope > button')) {
        select.prepend(current.button);
        syncIntrinsicSize(select, current.button);
        current.label.textContent = select.selectedOptions[0]?.label || '';
        return;
      }
    }
    release(select);
    // Preserve a control that already supplies its own custom picker button.
    let button = select.querySelector(':scope > button'),
      label = button?.querySelector('selectedcontent');
    if (button && !button.classList.contains('select-label-button')) return;
    if (!button) {
      button = doc.createElement('button');
      label = doc.createElement('selectedcontent');
      const viewport = doc.createElement('span');
      button.type = 'button';
      button.className = 'select-label-button';
      viewport.className = 'select-label-viewport';
      viewport.append(label);
      button.append(viewport);
      select.prepend(button);
    }
    if (!label.hasChildNodes()) label.textContent = select.selectedOptions[0]?.label || '';
    syncIntrinsicSize(select, button);
    // Some Chromium versions retain their anonymous fallback label after a
    // button is inserted dynamically. Hide its ink, leaving native semantics
    // intact, and clip our selectedcontent independently of the fixed arrow.
    select.classList.add('select-label-control');
    const options = new win.MutationObserver((changes) => {
      if (
        !changes.some(
          (change) =>
            change.target === select ||
            (change.target.nodeType === 1 ? change.target : change.target.parentElement)?.closest('option')
        )
      )
        return;
      syncIntrinsicSize(select, button);
      const text = select.selectedOptions[0]?.label || '';
      if (label.textContent !== text) label.textContent = text;
    });
    options.observe(select, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['label', 'selected']
    });
    const entry = { select, button, label, options };
    entries.set(select, entry);
    targets.set(select, entry);
    targets.set(label, entry);
    resize.observe(select);
    resize.observe(label);
  }
  const visit = (node, action) => {
    if (node.nodeType !== 1) return;
    if (node.matches(SELECT)) action(node);
    node.querySelectorAll(SELECT).forEach(action);
  };
  doc.querySelectorAll(SELECT).forEach(decorate);
  const observer = new win.MutationObserver((records) => {
    for (const record of records) {
      if (record.target.nodeType === 1 && record.target.matches(SELECT)) decorate(record.target);
      for (const node of record.addedNodes) visit(node, decorate);
      for (const node of record.removedNodes)
        visit(node, (select) => {
          if (!select.isConnected) release(select);
        });
    }
  });
  observer.observe(doc.body, { childList: true, subtree: true });
  return () => {
    if (resizeFrame !== null) win.cancelAnimationFrame(resizeFrame);
    dirty.clear();
    observer.disconnect();
    resize.disconnect();
    for (const entry of entries.values()) entry.options.disconnect();
    entries.clear();
  };
}
