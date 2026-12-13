const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { ProjectJournal } = require('../journal/project-journal.cjs');
const { isArchiveV2 } = require('../journal/archive-codec.cjs');
const { readTextureAssets } = require('./texture-files.cjs');

async function writeConvertedFile(directory, sourcePath, extension, content) {
  let stem = path.parse(sourcePath).name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/g, '');
  stem = stem.slice(0, 150) || 'untitled';
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(stem)) stem = `_${stem}`;
  for (let index = 1; ; index++) {
    const name = `${stem}${index > 1 ? `-${index}` : ''}.${extension}`;
    const destination = path.join(directory, name);
    let handle;
    try {
      handle = await fs.open(destination, 'wx');
    } catch (error) {
      if (error.code === 'EEXIST') continue;
      throw error;
    }
    try {
      try {
        await handle.writeFile(content);
        await handle.sync();
      } finally {
        await handle.close();
      }
    } catch (error) {
      await fs.rm(destination, { force: true });
      throw error;
    }
    return name;
  }
}

function registerModelConversion({ handleIpc, openFileDialog }) {
  const sessions = new Map();
  function session(event, id) {
    const job = sessions.get(id);
    if (!job || job.sender !== event.sender) throw Error('Model conversion session is unavailable');
    return job;
  }
  function input(job, index) {
    const entry = Number.isInteger(index) && job.inputs[index];
    if (!entry) throw Error('Model conversion input is unavailable');
    return entry;
  }

  handleIpc('model-convert:begin', async (event, files) => {
    if (!Array.isArray(files) || !files.length || files.some((file) =>
      typeof file !== 'string' || !path.isAbsolute(file) || !/\.(cbmodel|bbmodel)$/i.test(file)
    )) throw Error('ui.model-convert-invalid-inputs');
    const picked = await openFileDialog(event, {
      title: 'ui.model-convert-output',
      properties: ['openDirectory', 'createDirectory']
    });
    if (picked.canceled || !picked.filePaths[0] || event.sender.isDestroyed()) return null;
    const id = randomUUID();
    const directory = picked.filePaths[0];
    const inputs = files.map((filePath) => ({ filePath, isBlockbench: /\.bbmodel$/i.test(filePath) }));
    const destroyed = () => sessions.delete(id);
    sessions.set(id, { directory, inputs, sender: event.sender, destroyed });
    event.sender.once('destroyed', destroyed);
    return { id, directory };
  });

  handleIpc('model-convert:read', async (event, { id, index }) => {
    const { filePath, isBlockbench } = input(session(event, id), index);
    const bytes = await fs.readFile(filePath);
    let data;
    if (!isBlockbench && (isArchiveV2(bytes) || bytes.subarray(0, 2).toString('ascii') === 'PK')) {
      data = await ProjectJournal.readArchiveSnapshot(bytes);
    } else {
      try {
        data = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));
      } catch {
        throw Error('ui.model-convert-invalid-model');
      }
    }
    if (!Array.isArray(data?.elements) || (isBlockbench ? !data.meta?.format_version : data.meta?.model_format))
      throw Error('ui.model-convert-invalid-model');
    const textureAssets = await readTextureAssets(data, filePath, {
      preferEmbedded: true,
      requireSources: true
    });
    return { data, textureAssets };
  });

  handleIpc('model-convert:write', async (event, { id, index, content }) => {
    const job = session(event, id);
    const { filePath, isBlockbench } = input(job, index);
    if (typeof content !== 'string') throw Error('ui.model-convert-invalid-model');
    const bytes = isBlockbench ? await ProjectJournal.packSnapshot(content) : content;
    return writeConvertedFile(job.directory, filePath, isBlockbench ? 'cbmodel' : 'bbmodel', bytes);
  });

  handleIpc('model-convert:end', (event, id) => {
    const job = session(event, id);
    job.sender.removeListener('destroyed', job.destroyed);
    sessions.delete(id);
  });
}

module.exports = { registerModelConversion };
