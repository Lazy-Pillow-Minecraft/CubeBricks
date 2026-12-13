import { translateUiText as t } from '../../common/config/app-config.js';
import { bindDialogDrag } from '../../utils/dom/dialog-drag.js';
import { createUvRemapTool } from './uv-remap-tool.js';
import { createModelConversionTool } from './model-conversion-tool.js';

// Home tools are independent of the active project/editor tool selection.
// New utilities can add a page here without modifying the editor toolbar.
export function createHomeTools({ $, getShapePacksReady, serializeCbmodel }) {
  let dialog = null,
    uvRemap = null;
  function open() {
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.id = 'homeToolsDialog';
      dialog.className = 'theme-dialog home-tools-dialog';
      dialog.dataset.fileDropZone = 'home-tools';
      dialog.setAttribute('aria-labelledby', 'homeToolsTitle');
      dialog.innerHTML = `<div class="dialog-heading"><h2 id="homeToolsTitle">${t('ui.home-tools')}</h2>
        <button type="button" class="close-button" aria-label="${t('ui.uv-remap-close')}">×</button></div>
        <div class="settings-layout home-tools-layout"><nav class="settings-nav" aria-label="${t('ui.home-tools')}">
        <button type="button" data-home-tool="uv" class="active" aria-pressed="true">${t('ui.uv-remap-batch')}</button>
        <button type="button" data-home-tool="models" aria-pressed="false">${t('ui.model-convert-title')}</button></nav>
        <section class="home-tools-content" data-home-tool-page="uv"></section>
        <section class="home-tools-content" data-home-tool-page="models" hidden></section></div>`;
      document.body.append(dialog);
      bindDialogDrag(dialog, dialog.querySelector('.dialog-heading'));
      const pages = [...dialog.querySelectorAll('[data-home-tool-page]')];
      const buttons = [...dialog.querySelectorAll('[data-home-tool]')];
      uvRemap = createUvRemapTool(pages[0]);
      const modelConversion = createModelConversionTool(pages[1], { getShapePacksReady, serializeCbmodel });
      for (const button of buttons) {
        button.onclick = () => {
          for (const entry of buttons) {
            entry.classList.toggle('active', entry === button);
            entry.setAttribute('aria-pressed', String(entry === button));
          }
          for (const page of pages) page.hidden = page.dataset.homeToolPage !== button.dataset.homeTool;
        };
      }
      dialog.querySelector('.close-button').onclick = () => dialog.close();
      dialog.addEventListener('close', () => {
        uvRemap.cancel();
        modelConversion.cancel();
      });
    }
    if (!dialog.open) dialog.showModal();
  }
  $('#homeTools').addEventListener('click', open);
  return {
    open,
    get uvRemap() {
      return uvRemap;
    }
  };
}
