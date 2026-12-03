import { translateUiText as t } from '../../common/config/app-config.js';
import { bindDialogDrag } from '../../utils/dom/dialog-drag.js';
import { createUvRemapTool } from './uv-remap-tool.js';

// Home tools are independent of the active project/editor tool selection.
// New utilities can add a page here without modifying the editor toolbar.
export function createHomeTools({ $ }) {
  let dialog = null,
    uvRemap = null;
  function open() {
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.id = 'homeToolsDialog';
      dialog.className = 'theme-dialog home-tools-dialog';
      dialog.setAttribute('aria-labelledby', 'homeToolsTitle');
      dialog.innerHTML = `<div class="dialog-heading"><h2 id="homeToolsTitle">${t('ui.home-tools')}</h2>
        <button type="button" class="close-button" aria-label="${t('ui.uv-remap-close')}">×</button></div>
        <div class="settings-layout home-tools-layout"><nav class="settings-nav" aria-label="${t('ui.home-tools')}">
        <button type="button" class="active">${t('ui.uv-remap-batch')}</button></nav><section class="home-tools-content"></section></div>`;
      document.body.append(dialog);
      bindDialogDrag(dialog, dialog.querySelector('.dialog-heading'));
      uvRemap = createUvRemapTool(dialog.querySelector('.home-tools-content'));
      dialog.querySelector('.close-button').onclick = () => dialog.close();
      dialog.addEventListener('close', () => uvRemap.cancel());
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
