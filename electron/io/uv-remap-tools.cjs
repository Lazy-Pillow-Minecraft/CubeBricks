const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

function registerUvRemapTools({ handleIpc, openFileDialog }) {
  const exports = new Map();
  const owner = (event, id) => {
    const job = exports.get(id);
    if (!job || job.sender !== event.sender.id) throw Error('UV export session is unavailable');
    return job;
  };
  handleIpc('uv-remap:begin-export', async (event) => {
    const result = await openFileDialog(event, {
      title: 'ui.uv-remap-output-folder',
      properties: ['openDirectory', 'createDirectory']
    });
    if (result.canceled || !result.filePaths[0]) return null;
    const id = crypto.randomUUID(),
      directory = path.resolve(result.filePaths[0]);
    const destroyed = () => exports.delete(id);
    exports.set(id, { directory, sender: event.sender.id, destroyed });
    event.sender.once('destroyed', destroyed);
    return { id, directory };
  });
  handleIpc('uv-remap:write-image', async (event, payload) => {
    const job = owner(event, payload.id);
    if (
      typeof payload.dataUrl !== 'string' ||
      payload.dataUrl.length > 256 * 1024 * 1024 ||
      !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(payload.dataUrl)
    )
      throw Error('PNG export is invalid');
    const bytes = Buffer.from(payload.dataUrl.slice('data:image/png;base64,'.length), 'base64');
    if (!bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])))
      throw Error('PNG export is invalid');
    const stem =
      String(payload.name || 'texture')
        .replace(/\.png$/i, '')
        .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
        .replace(/[. ]+$/g, '')
        .slice(0, 150) || 'texture';
    for (let index = 0; index < 10000; index++) {
      const name = `${/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(stem) ? '_' : ''}${stem}${index ? `-${index + 1}` : ''}.png`;
      const destination = path.join(job.directory, name);
      try {
        await fs.writeFile(destination, bytes, { flag: 'wx' });
        return name;
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
      }
    }
    throw Error('Too many files with the same output name');
  });
  handleIpc('uv-remap:end-export', (event, id) => {
    const job = owner(event, id);
    event.sender.removeListener('destroyed', job.destroyed);
    exports.delete(id);
    return true;
  });
}

module.exports = { registerUvRemapTools };
