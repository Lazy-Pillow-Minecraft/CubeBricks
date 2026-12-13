import { CubeBricksProject } from '../model.js';
import { ConfigKey, resolveUiLanguage, translateUiKey, translateUiText } from '../common/config/app-config.js';
import { createModelProjectData, ModelFormatId, modelFormatRegistry } from '../common/config/model-formats.js';
import { createNewProjectDialog } from './new-project-dialog.js';
import { initializeImageLayer } from '../texture/assets/image-asset.js';
import { projectConversionFormats } from './project-transforms.js';
import { showAppChoice, showAppConfirm } from '../screen/prompt-dialog.js';
import { androidProjectWorkspace } from '../mobile/project-workspace.js';

export function createModelFormatPicker({
  $,
  escapeHtml,
  escapeAttribute,
  addProjectTab,
  markDirty,
  toast,
  configRegistry,
  openWorkspaceProject,
  deleteWorkspaceProject,
  showContextMenu,
  projectActions,
  openSkinPicker
}) {
  let homeCoverObserver = null;
  const newProjectDialog = createNewProjectDialog({
    $,
    language: () => resolveUiLanguage(configRegistry.get(ConfigKey.LANGUAGE)),
    createProject: (format, initialData) => {
      const project = new CubeBricksProject(initialData);
      const textureAssets = [];
      if (format.id === ModelFormatId.IMAGE) {
        const canvas = document.createElement('canvas');
        [canvas.width, canvas.height] = project.textureSize;
        textureAssets.push(
          initializeImageLayer(
            {
              _uid: crypto.randomUUID(),
              name: `${project.name}.png`,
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
      addProjectTab(project, { dirty: true, textureAssets });
      markDirty();
      toast(`已建立 ${translateUiText(format.name)}`);
    },
    toast
  });
  const MODEL_FORMAT_ICONS = Object.freeze({
    generic: 'reference-grid',
    image: 'image-format',
    skin: 'skin',
    particle: 'particle',
    'java-block': 'java-block',
    'bedrock-entity': 'bedrock-entity',
    'bedrock-block': 'bedrock-block',
    'modded-entity': 'modded-entity'
  });

  function modelFormatIconMarkup(icon) {
    const asset = Object.hasOwn(MODEL_FORMAT_ICONS, icon) ? MODEL_FORMAT_ICONS[icon] : MODEL_FORMAT_ICONS.generic;
    return `<span class="ui-mask-icon" aria-hidden="true" style="--ui-icon:url('assets/ui-icons/${asset}.svg')"></span>`;
  }

  function renderHomeFormats() {
    const container = $('#homeFormatList');
    if (!container) return;
    const categories = new Map();
    for (const format of modelFormatRegistry.list()) {
      if (format.id === ModelFormatId.GECKOLIB) continue;
      if (!categories.has(format.category)) categories.set(format.category, []);
      categories.get(format.category).push(format);
    }
    container.innerHTML = [...categories]
      .map(
        ([category, formats]) =>
          `<section><h3>${escapeHtml(category === 'general' ? '通用' : category === 'minecraft' ? 'Minecraft' : category)}</h3>${formats.map((format) => `<button type="button" data-home-format="${escapeAttribute(format.id)}" ${format.status === 'placeholder' ? 'disabled' : ''} title="${escapeAttribute(format.description || format.name)}">${modelFormatIconMarkup(format.icon)}<span>${escapeHtml(format.name)}</span></button>`).join('')}</section>`
      )
      .join('');
  }

  async function renderProjectHome(refresh = false) {
    renderHomeFormats();
    const container = $('#homeProjectList');
    if (!container) return;
    if (androidProjectWorkspace) {
      const refreshButton = $('#homeRefreshProjects');
      const hasFolder = androidProjectWorkspace.hasFolder();
      refreshButton.textContent = translateUiText(hasFolder ? '重新整理' : '選擇項目資料夾');
      delete refreshButton.dataset.chooseFolder;
      try {
        const projects = await androidProjectWorkspace.list();
        container.innerHTML = projects.length
          ? projects.map((project) => `<button type="button" class="project-home-card" data-home-project="${escapeAttribute(project.journalId)}"><span class="project-home-cover"><span class="ui-mask-icon mobile-project-icon" aria-hidden="true"></span></span><strong>${escapeHtml(project.name)}</strong><small>${escapeHtml(project.modifiedAt ? new Date(project.modifiedAt).toLocaleString() : '')}</small></button>`).join('')
          : `<p class="project-home-empty">${escapeHtml(translateUiText('尚無本機項目。'))}</p>`;
      } catch (error) {
        container.textContent = `項目列表讀取失敗：${error.message}`;
        refreshButton.textContent = translateUiText('選擇項目資料夾');
        refreshButton.dataset.chooseFolder = 'true';
      }
      return;
    }
    if (!window.cubeBricksDesktop?.listWorkspaceProjects) {
      container.innerHTML = '<p class="project-home-empty">本機工作項目只在桌面版顯示。</p>';
      return;
    }
    try {
      const deferredCovers = Boolean(window.cubeBricksDesktop.loadProjectCover && window.IntersectionObserver);
      const emptyMessage = document.documentElement.dataset.mobile === 'portrait'
        ? '尚無工作項目。從上方選擇模型格式開始吧。'
        : '尚無工作項目。從左側選擇模型格式開始吧。';
      const projects = await window.cubeBricksDesktop.listWorkspaceProjects({
        refresh,
        includeCovers: !deferredCovers
      });
      homeCoverObserver?.disconnect();
      container.innerHTML = projects.length
        ? projects
            .map(
              (project) =>
                `<button type="button" class="project-home-card" data-home-project="${escapeAttribute(project.journalId)}"><span class="project-home-cover">${project.cover ? `<img src="${escapeAttribute(project.cover)}" alt="" />` : '<span aria-hidden="true">封面待生成</span>'}</span><strong>${escapeHtml(project.name || '未命名')}</strong><small>${escapeHtml(project.filePath || (project.persistent ? '已保存的工作項目' : '從未保存的工作項目'))}</small><small>${escapeHtml(project.modifiedAt ? new Date(project.modifiedAt).toLocaleString() : '')} · ${project.elementCount || 0} 個元素</small></button>`
            )
            .join('')
        : `<p class="project-home-empty">${escapeHtml(translateUiText(emptyMessage))}</p>`;
      if (deferredCovers) {
        const observer = new IntersectionObserver(
          (entries) => {
            for (const entry of entries) {
              if (!entry.isIntersecting) continue;
              const card = entry.target;
              observer.unobserve(card);
              const journalId = card.dataset.homeProject;
              void window.cubeBricksDesktop
                .loadProjectCover({ journalId })
                .then((cover) => {
                  if (!cover || !card.isConnected || card.dataset.homeProject !== journalId) return;
                  const preview = card.querySelector('.project-home-cover');
                  if (preview) preview.innerHTML = `<img src="${escapeAttribute(cover)}" alt="" />`;
                })
                .catch((error) => console.warn('項目封面讀取失敗', error));
            }
          },
          { root: container.closest('.project-home-projects'), rootMargin: '160px 0px' }
        );
        homeCoverObserver = observer;
        container.querySelectorAll('[data-home-project]').forEach((card) => observer.observe(card));
      }
    } catch (error) {
      container.textContent = `項目列表讀取失敗：${error.message}`;
    }
  }

  function bindProjectHome() {
    const pending = new Set();
    $('#homeFormatList')?.addEventListener('click', (event) => {
      const button = event.target.closest('[data-home-format]');
      if (button && !button.disabled) newProject(button.dataset.homeFormat);
    });
    $('#homeRefreshProjects')?.addEventListener('click', async (event) => {
      const button = event.currentTarget;
      try {
        if (androidProjectWorkspace && (!androidProjectWorkspace.hasFolder() || button.dataset.chooseFolder)) {
          if (!(await androidProjectWorkspace.ensureFolder({ chooseAgain: true }))) return;
        }
        await renderProjectHome(true);
      } catch (error) {
        toast(error.message);
      }
    });
    $('#homeProjectList')?.addEventListener('click', async (event) => {
      const button = event.target.closest('[data-home-project]');
      if (!button) return;
      button.disabled = true;
      try {
        await openWorkspaceProject(button.dataset.homeProject);
      } catch (error) {
        toast(`打開工作項目失敗：${error.message}`);
        button.disabled = false;
      }
    });
    $('#homeProjectList')?.addEventListener('contextmenu', (event) => {
      const card = event.target.closest('[data-home-project]');
      if (!card) return;
      const journalId = card.dataset.homeProject;
      const name = card.querySelector('strong')?.textContent || '項目';
      const deleteItem = {
        label: '刪除項目',
        danger: true,
        action: async () => {
          if (androidProjectWorkspace && !(await showAppConfirm(`確定要刪除「${name}」？`))) return;
          try {
            if (await deleteWorkspaceProject(journalId)) await renderProjectHome();
          } catch (error) {
            toast(`刪除項目失敗：${error.message}`);
          }
        }
      };
      if (androidProjectWorkspace) {
        showContextMenu(event, { title: name, source: card, items: [deleteItem] });
        return;
      }
      const act =
        (action, message = null) =>
        async () => {
          if (pending.has(journalId)) return;
          pending.add(journalId);
          try {
            const project = await action();
            await renderProjectHome();
            if (message && project) toast(translateUiKey(message, [project.name]));
          } catch (error) {
            toast(translateUiText(error.message));
          } finally {
            pending.delete(journalId);
          }
        };
      showContextMenu(event, {
        title: name,
        source: card,
        items: [
          { label: 'ui.project-edit-properties', action: act(() => projectActions.edit(journalId)) },
          {
            label: 'ui.project-duplicate',
            action: act(() => projectActions.duplicate(journalId), 'ui.project-duplicated')
          },
          {
            label: 'ui.project-convert',
            children: projectConversionFormats().map((format) => ({
              label: translateUiText(format.name),
              action: act(async () => {
                const choice = await showAppChoice({
                  title: translateUiKey('ui.project-convert'),
                  message: translateUiKey('ui.project-convert-target', [translateUiText(format.name)]),
                  detail: translateUiKey('ui.project-convert-mode-help'),
                  checkboxLabel: translateUiKey('ui.project-convert-copy'),
                  checkboxChecked: true,
                  buttons: [translateUiKey('ui.project-convert-start'), translateUiText('取消')]
                });
                if (choice.index !== 0) return;
                return projectActions.convert(journalId, format.id, { createCopy: choice.checked });
              }, 'ui.project-converted')
            }))
          },
          { separator: true },
          deleteItem
        ]
      });
    });
    window.addEventListener('cubebricks:project-home', () => void renderProjectHome());
    window.addEventListener('cubebricks:workspace-projects-changed', () => void renderProjectHome());
    window.addEventListener('cubebricks:project-cover-updated', () => {
      if (document.body.classList.contains('project-home-active')) void renderProjectHome();
    });
  }

  function newProject(formatId) {
    const format = modelFormatRegistry.get(formatId);
    if (!format) return toast('未知模型格式');
    if (format.status === 'placeholder') return toast(format.placeholderReason || '這個格式尚未實現');
    if (format.id === ModelFormatId.MINECRAFT_SKIN) return void openSkinPicker();
    if (![ModelFormatId.MODDED_ENTITY, ModelFormatId.PARTICLE].includes(format.id))
      return void newProjectDialog.open(format);
    const initialData = createModelProjectData(format.id, {
      name: 'untitled',
      language: resolveUiLanguage(configRegistry.get(ConfigKey.LANGUAGE))
    });
    const project = new CubeBricksProject({ name: 'untitled', ...initialData });
    addProjectTab(project, { dirty: true, textureAssets: [] });
    markDirty();
    toast(`已建立 ${translateUiText(format.name)}`);
  }

  return {
    renderProjectHome,
    bindProjectHome
  };
}
