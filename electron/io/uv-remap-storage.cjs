const fs = require('node:fs/promises');
const crypto = require('node:crypto');
const { parseUvRemap } = require('../../src/texture/uv/uv-remap-raster.js');
const UV_FILE = /^uv_remaps\/\d{8,}(?:-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})?\.cbuv$/;

async function writeUvRemap(journal, record, sequence, parent, writeJson) {
  if (!record) return null;
  if (
    record.format !== 'cubebricks-uv-remap' ||
    record.version !== 1 ||
    !['changes', 'added', 'removed', 'sourceTextures', 'targetTextures'].every((key) => Array.isArray(record[key]))
  )
    throw Error('UV remap record is invalid');
  // Snapshot-only archives restart history numbering at one while retaining
  // the independent UV files. A sequence alone would overwrite an older map
  // as soon as the reopened project generates its next texture template.
  const id = crypto.randomUUID(),
    file = `uv_remaps/${String(sequence).padStart(8, '0')}-${id}.cbuv`;
  const saved = { ...record, id, projectUuid: journal.projectUuid, history: { sequence, parent } };
  await writeJson(journal.file(file), saved);
  return {
    file,
    version: 1,
    changes: record.changes.length,
    added: record.added.length,
    removed: record.removed.length
  };
}

async function uvRemapFile(journal, sequence) {
  const record = await journal.manifest(Number(sequence));
  const file = record.uvRemap?.file;
  if (!UV_FILE.test(file || '')) throw Error('UV remap file is unavailable');
  const absolute = journal.file(file);
  await fs.access(absolute);
  return absolute;
}

async function uvRemapArchiveEntries(journal) {
  let names;
  try {
    names = await fs.readdir(journal.file('uv_remaps'));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  return Promise.all(
    names
      .filter((name) => UV_FILE.test(`uv_remaps/${name}`))
      .map(async (name) => [`uv_remaps/${name}`, await fs.readFile(journal.file(`uv_remaps/${name}`))])
  );
}

module.exports = { writeUvRemap, uvRemapFile, uvRemapArchiveEntries, validateUvRemap: parseUvRemap };
