import { androidFiles } from './files.js';
import { showAppConfirm } from '../screen/prompt-dialog.js';
import { translateUiText } from '../common/config/app-config.js';

function request(start) {
  const id = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    const receive = ({ detail }) => {
      if (detail.id !== id) return;
      removeEventListener('cubebricks:workspace-result', receive);
      if (detail.error) reject(new Error(detail.error));
      else resolve(detail.value);
    };
    addEventListener('cubebricks:workspace-result', receive);
    try {
      start(id);
    } catch (error) {
      removeEventListener('cubebricks:workspace-result', receive);
      reject(error);
    }
  });
}

const call = (action, key = '', name = '', content = '') =>
  request((id) => androidFiles.projectWorkspace(id, action, key, name, content));
let selectingFolder;

async function ensureFolder({ chooseAgain = false } = {}) {
  if (!chooseAgain && androidFiles.hasProjectFolder()) return true;
  selectingFolder ??= (async () => {
    const approved = await showAppConfirm(translateUiText('此權限僅用於保存和打開所選資料夾內的 CubeBricks 項目。'), {
      title: translateUiText('選擇項目資料夾'),
      buttons: [translateUiText('選擇項目資料夾'), translateUiText('取消')]
    });
    return approved && (await request((id) => androidFiles.chooseProjectFolder(id)));
  })().finally(() => {
    selectingFolder = null;
  });
  return selectingFolder;
}

export const androidProjectWorkspace = androidFiles?.projectWorkspace
  ? {
      hasFolder: () => androidFiles.hasProjectFolder(),
      ensureFolder,
      list: () => call('list'),
      async read(id) {
        const { name, data } = await call('read', id);
        const bytes = Uint8Array.from(atob(data), (character) => character.charCodeAt(0));
        return new File([bytes], name);
      },
      write: (id, name, content) => call('write', id, name, content),
      delete: (id) => call('delete', id)
    }
  : null;
