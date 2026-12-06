import { duplicateProjectData, convertProjectType } from './project-transforms.js';
import { pendingPaintCommit, consumePaintCommitError } from '../paint/commit-order.js';
import { initializeImageLayer } from '../texture/assets/image-asset.js';

export function createWorkspaceProjectActions({ tabs, files, flushProjectJournal }) {
  async function withProject(journalId, action, keepOpen = false) {
    const existing = tabs.tabs.find((tab) => tab.journalId === journalId);
    const tab = await files.openWorkspaceProject(journalId, { activate: false });
    let completed = false;
    try {
      await pendingPaintCommit(tab.session.project);
      const error = consumePaintCommitError(tab.session.project);
      if (error) throw error;
      tabs.syncActiveProjectTab();
      const result = await action(tab);
      completed = true;
      return result;
    } finally {
      if (completed && !existing && !keepOpen && tab.id !== tabs.activeId) tabs.removeProjectTab(tab);
    }
  }
  async function duplicate(source, formatId = null) {
    const listed = await window.cubeBricksDesktop.listWorkspaceProjects({ includeCovers: false });
    const names = new Set([
      ...listed.map((project) => project.name),
      ...tabs.tabs.flatMap((tab) => (tab.session ? [tab.session.project.name] : []))
    ]);
    const base = source.session.project.name + '_copy';
    let name = base,
      index = 2;
    while (names.has(name)) name = base + '_' + index++;
    const textureAssets = await files.serializableTextureAssets(source.session.textureAssets);
    const copy = duplicateProjectData({ ...source.session, textureAssets }, name);
    const tab = tabs.addProjectTab(copy.project, {
      textureAssets: copy.textureAssets,
      textureGroups: copy.textureGroups,
      activate: false,
      dirty: true,
      persistent: true,
      operationId: 'core.project.duplicate'
    });
    await tab.journalReady;
    if (formatId) await convert(tab, formatId);
    await window.cubeBricksDesktop.retainProjectJournal({ journalId: tab.journalId });
    if (window.cubeBricksDesktop.loadProjectCover && window.cubeBricksDesktop.saveProjectCover) {
      const cover = await window.cubeBricksDesktop.loadProjectCover({ journalId: source.journalId });
      if (cover) await window.cubeBricksDesktop.saveProjectCover({ journalId: tab.journalId, dataUrl: cover });
    }
    const project = tab.session.project;
    tabs.removeProjectTab(tab);
    return project;
  }

  async function convert(tab, formatId) {
    if (tab.session.project.formatId === formatId) return;
    const project = convertProjectType(tab.session.project, formatId);
    const textureAssets = [...tab.session.textureAssets];
    if (formatId === 'image' && !textureAssets.length) {
      const canvas = document.createElement('canvas');
      [canvas.width, canvas.height] = project.textureSize;
      textureAssets.push(
        initializeImageLayer(
          {
            _uid: crypto.randomUUID(),
            name: project.name + '.png',
            source: canvas.toDataURL('image/png'),
            uvWidth: canvas.width,
            uvHeight: canvas.height,
            kind: 'BLANK',
            useAsDefault: true
          },
          project
        )
      );
    }
    if (formatId === 'bedrock_particle' && textureAssets[0]) {
      project.formatData.particleEditor.textureSource = textureAssets[0].source;
    }
    tabs.replaceProject(tab, project, 'core.project.convert', textureAssets);
    await flushProjectJournal(tab);
    await tab.journalReady;
    await tab.journalWrites;
    if (tab.journalPending || tab.journalFailedWrites?.length) throw Error('ui.project-change-pending');
    return project;
  }

  return {
    edit(journalId) {
      return withProject(journalId, (tab) => tabs.openProjectInfo(tab.id), true);
    },
    duplicate(journalId) {
      return withProject(journalId, (source) => duplicate(source));
    },
    convert(journalId, formatId, { createCopy = true } = {}) {
      return withProject(journalId, (tab) => (createCopy ? duplicate(tab, formatId) : convert(tab, formatId)));
    }
  };
}
