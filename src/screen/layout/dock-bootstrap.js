import { DockManager } from './dock-manager.js';
import { dockPanelRegistry } from '../docks/builtin.js';
import { ConfigKey, configRegistry } from '../../common/config/app-config.js';
import { animationHasVariables } from '../../common/core/animation-format.js';

export function createDockSystem({
  state,
  layoutProfile,
  $,
  stopUvPreviewAnimation,
  refreshUvPreview,
  uvPreviewController,
  syncTexturePreviewPriority,
  scheduleOutlinerWindow,
  renderScene,
  toast
}) {
  const dockManager = new DockManager({
    root: $('.workspace'),
    layoutProfile,
    definitions: dockPanelRegistry.list(),
    heightSnapping: configRegistry.get(ConfigKey.DOCK_HEIGHT_SNAP),
    isPanelAvailable: (id) => id !== 'variables' || animationHasVariables(state.project),
    onStorageError: () => toast('ui.dock-layout-save-failed'),
    onInteraction: (active) => {
      state.layoutResizing = active;
      if (active) stopUvPreviewAnimation();
      else requestAnimationFrame(refreshUvPreview);
    },
    onLayoutChange: () => {
      uvPreviewController.uvPreviewRenderDirty = true;
      syncTexturePreviewPriority();
      scheduleOutlinerWindow();
      requestAnimationFrame(renderScene);
    }
  });
  dockManager.setMode(state.mode);
  configRegistry.subscribe(ConfigKey.DOCK_HEIGHT_SNAP, ({ value }) => dockManager.setHeightSnapping(value));
  return dockManager;
}
