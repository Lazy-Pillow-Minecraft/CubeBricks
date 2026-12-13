const { contextBridge, ipcRenderer, webUtils } = require('electron');

const languageArgument = '--cubebricks-system-languages=';
const systemLanguages =
  process.argv
    .find((argument) => argument.startsWith(languageArgument))
    ?.slice(languageArgument.length)
    .split(',')
    .filter(Boolean) || [];

contextBridge.exposeInMainWorld('cubeBricksDesktop', {
  loadAppearance: () => ipcRenderer.invoke('appearance:read'),
  saveAppearance: (value) => ipcRenderer.invoke('appearance:write', value),
  loadDockLayout: () => ipcRenderer.invoke('dock-layout:read'),
  saveDockLayout: (value) => ipcRenderer.invoke('dock-layout:write', value),
  systemLanguages,
  setUiLanguage: (language) => ipcRenderer.invoke('app:ui-language', language),
  openProject: (filePath = null) => ipcRenderer.invoke('project:open', filePath ? { filePath } : {}),
  readSkinLibraryAsset: (relativePath) => ipcRenderer.invoke('skin-library:read', relativePath),
  getPathForFile: (file) => webUtils.getPathForFile(file),
  readTextureAnimationMetadata: (payload) => ipcRenderer.invoke('texture:animation-metadata', payload),
  saveTexture: (payload) => ipcRenderer.invoke('texture:save', payload),
  onExternalProjectOpen: (listener) => {
    const handler = (_event, filePath) => listener(filePath);
    ipcRenderer.on('project:external-open', handler);
    void ipcRenderer.invoke('project:external-ready');
    return () => ipcRenderer.removeListener('project:external-open', handler);
  },
  saveProjectCover: (payload) => ipcRenderer.invoke('project:cover-save', payload),
  loadProjectCover: (payload) => ipcRenderer.invoke('project:cover-get', payload),
  onProjectOpenProgress: (listener) => {
    const handler = (_event, progress) => listener(progress);
    ipcRenderer.on('project:open-progress', handler);
    return () => ipcRenderer.removeListener('project:open-progress', handler);
  },
  onProjectHistoryProgress: (listener) => {
    const handler = (_event, progress) => listener(progress);
    ipcRenderer.on('project:history-progress', handler);
    return () => ipcRenderer.removeListener('project:history-progress', handler);
  },
  onPromptRequest: (listener) => {
    const handler = (_event, request) => listener(request);
    ipcRenderer.on('app:prompt-request', handler);
    return () => ipcRenderer.removeListener('app:prompt-request', handler);
  },
  respondPrompt: (response) => ipcRenderer.invoke('app:prompt-response', response),
  saveProject: (payload) => ipcRenderer.invoke('project:save', payload),
  exportProject: (payload) => ipcRenderer.invoke('project:export', payload),
  saveCaptureImage: (payload) => ipcRenderer.invoke('image:save-capture', payload),
  loadColorMap: () => ipcRenderer.invoke('palette:load'),
  saveColorMap: (content) => ipcRenderer.invoke('palette:save', content),
  exportColorMap: (content, filename) => ipcRenderer.invoke('palette:export', { content, filename }),
  copyCaptureImage: (dataUrl) => ipcRenderer.invoke('image:copy-capture', dataUrl),
  readClipboardImage: () => ipcRenderer.invoke('image:clipboard-read'),
  initProjectJournal: (payload) => ipcRenderer.invoke('project:journal-init', payload),
  discardProjectJournal: (payload) => ipcRenderer.invoke('project:journal-discard', payload),
  retainProjectJournal: (payload) => ipcRenderer.invoke('project:journal-save', payload),
  releaseProjectJournal: (payload) => ipcRenderer.invoke('project:journal-release', payload),
  deleteWorkspaceProject: (payload) => ipcRenderer.invoke('project:delete-workspace', payload),
  commitProjectJournal: (payload) => ipcRenderer.invoke('project:journal-commit', payload),
  compactProjectJournal: (payload) => ipcRenderer.invoke('project:journal-compact', payload),
  updateProjectJournalSettings: (payload) => ipcRenderer.invoke('project:journal-settings', payload),
  checkoutProjectJournal: (payload) => ipcRenderer.invoke('project:journal-checkout', payload),
  projectJournalState: (payload) => ipcRenderer.invoke('project:journal-state', payload),
  projectHistoryGraph: (payload) => ipcRenderer.invoke('project:history-graph', payload),
  pruneProjectHistoryBranch: (payload) => ipcRenderer.invoke('project:history-prune', payload),
  setProjectHistoryMark: (payload) => ipcRenderer.invoke('project:history-mark', payload),
  revealUvRemap: (payload) => ipcRenderer.invoke('project:uv-remap-reveal', payload),
  beginUvRemapExport: () => ipcRenderer.invoke('uv-remap:begin-export'),
  writeUvRemapImage: (payload) => ipcRenderer.invoke('uv-remap:write-image', payload),
  endUvRemapExport: (id) => ipcRenderer.invoke('uv-remap:end-export', id),
  beginModelConversion: (files) => ipcRenderer.invoke('model-convert:begin', files),
  readModelConversionInput: (id, index) => ipcRenderer.invoke('model-convert:read', { id, index }),
  writeModelConversionOutput: (id, index, content) => ipcRenderer.invoke('model-convert:write', { id, index, content }),
  endModelConversion: (id) => ipcRenderer.invoke('model-convert:end', id),
  listRecoverableProjects: () => ipcRenderer.invoke('project:journal-list-recoverable'),
  listWorkspaceProjects: (options) => ipcRenderer.invoke('project:list-workspace', options),
  recoverProjectJournal: (payload) => ipcRenderer.invoke('project:journal-recover', payload),
  projectWorkspaceRoot: () => ipcRenderer.invoke('project:workspace-root'),
  listShapePacks: () => ipcRenderer.invoke('shape-packs:list'),
  listResourcePacks: () => ipcRenderer.invoke('packs:list'),
  readFontPack: (id) => ipcRenderer.invoke('packs:font-data', id),
  openResourcePackFolder: (kind) => ipcRenderer.invoke('packs:open-folder', kind),
  installResourcePack: (kind) => ipcRenderer.invoke('packs:install', kind),
  removeResourcePack: (id) => ipcRenderer.invoke('packs:remove', id),
  orderResourcePacks: (order) => ipcRenderer.invoke('packs:order', order),
  chooseProjectWorkspaceRoot: () => ipcRenderer.invoke('project:choose-workspace-root'),
  setProjectWorkspaceRoot: (directory) => ipcRenderer.invoke('project:set-workspace-root', directory),
  onCloseRequested: (listener) => ipcRenderer.on('app:request-close', () => listener()),
  windowControl: (action) => ipcRenderer.invoke('app:window-control', action),
  getCursorClientPoint: () => ipcRenderer.invoke('app:cursor-client-point'),
  beginMainPerfCapture: () => ipcRenderer.invoke('app:perf-start'),
  endMainPerfCapture: () => ipcRenderer.invoke('app:perf-stop'),
  onWindowState: (listener) => {
    const handler = (_event, state) => listener(state);
    ipcRenderer.on('app:window-state', handler);
    return () => ipcRenderer.removeListener('app:window-state', handler);
  },
  retainedProjectTabs: () => ipcRenderer.invoke('app:retained-tabs'),
  confirmProjectClose: (payload) => ipcRenderer.invoke('app:confirm-close', payload),
  platform: process.platform
});
