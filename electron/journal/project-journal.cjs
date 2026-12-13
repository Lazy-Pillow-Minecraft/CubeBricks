const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const { packArchive, unpackArchive } = require('./archive-codec.cjs');
const { createTextureDelta, applyTextureDelta, textureSourceFingerprint } = require('./texture-delta.cjs');
const {
  stageJournalImport,
  resumeJournalImport,
  hasLargeHistory,
  HISTORY_ARCHIVE,
  HISTORY_MARKER
} = require('./journal-import.cjs');
const { openIndexedArchive } = require('./archive-index.cjs');
const { historyRecords, historyGraph, pruneHistoryBranch, compactHistory } = require('./journal-history.cjs');

const { historyRoute, readHistoryTextureRoot } = require('./journal-history-storage.cjs');
const { readHistoryMarks, setHistoryMark } = require('./history-marks.cjs');
const { writeUvRemap, uvRemapFile, uvRemapArchiveEntries, validateUvRemap } = require('../io/uv-remap-storage.cjs');

const FORMAT = 'cubebricks-journal';
const VERSION = 1;
const pretty = (value) => JSON.stringify(value, null, 2);
const comparable = (value) => JSON.stringify(value);
const digest = (value) => crypto.createHash('sha256').update(comparable(value)).digest('hex');
const canonical = (value) =>
  Array.isArray(value)
    ? value.map(canonical)
    : value && typeof value === 'object'
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, canonical(value[key])])
        )
      : value;
const validProjectUuid = (value) =>
  typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
function historySignature(manifest) {
  if (!manifest?.format || !Number.isInteger(manifest.sequence)) return null;
  const record = structuredClone(manifest);
  delete record.timestamp;
  delete record.requestId;
  // The UUID is the project's identity, not an edit in its transaction tree.
  if (record.information) {
    delete record.information.projectUuid;
    delete record.information.historyLimit;
    if (record.information.formatData) delete record.information.formatData.animationMolangPreview;
    if (record.information.formatData && !Object.keys(record.information.formatData).length)
      delete record.information.formatData;
    if (record.information.meta) delete record.information.meta.modifiedAt;
    detachReferenceImages(record.information);
  }
  return digest(canonical(record));
}
function textureDigest(asset) {
  if (!asset) return null;
  return digest(
    canonical({
      ...asset,
      source: textureSourceFingerprint(asset.source),
      ...(Array.isArray(asset.layers)
        ? { layers: asset.layers.map((layer) => ({ ...layer, source: textureSourceFingerprint(layer.source) })) }
        : {})
    })
  );
}
function comparableInformation(information) {
  const copy = structuredClone(information);
  delete copy.historyLimit;
  if (copy.formatData) delete copy.formatData.animationMolangPreview;
  if (copy.formatData && !Object.keys(copy.formatData).length) delete copy.formatData;
  if (copy.meta) delete copy.meta.modifiedAt;
  return comparable(copy);
}

async function atomicWrite(filename, bytes) {
  await fs.mkdir(path.dirname(filename), { recursive: true });
  const temporary = `${filename}.${crypto.randomUUID()}.tmp`;
  const file = await fs.open(temporary, 'wx');
  try {
    await file.writeFile(bytes);
    await file.sync();
  } finally {
    await file.close();
  }
  try {
    await fs.rename(temporary, filename);
  } catch (error) {
    await fs.rm(temporary, { force: true });
    throw error;
  }
}
async function writeJson(filename, value) {
  await atomicWrite(filename, pretty(value));
}
async function writeJsonPair(firstFile, firstValue, secondFile, secondValue) {
  const completed = await Promise.allSettled([writeJson(firstFile, firstValue), writeJson(secondFile, secondValue)]);
  const failed = completed.find((result) => result.status === 'rejected');
  if (failed) throw failed.reason;
}
async function readJson(filename, fallback = null) {
  try {
    return JSON.parse(await fs.readFile(filename, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return fallback;
    throw error;
  }
}
async function mapLimited(items, limit, task) {
  items = Array.isArray(items) ? items : [...items];
  const results = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await task(items[index], index);
    }
  });
  const completed = await Promise.allSettled(workers);
  const failed = completed.find((result) => result.status === 'rejected');
  if (failed) throw failed.reason;
  return results;
}
function safeId(value) {
  const id = String(value || '');
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(id)) throw new Error(`不安全的要素識別器：${id}`);
  return id;
}
function nodeFolder(node) {
  if (node.type === 'group') return `elements/groups/${safeId(node.uid)}`;
  const category = { cube: 'cubes', locator: 'locators' }[node.type] || 'shapes';
  return `elements/geometric/${category}/${safeId(node.uid)}`;
}
function referenceImageRecords(information) {
  const views = information.referenceImages;
  if (!views || typeof views !== 'object') return [];
  return Object.values(views)
    .flatMap((value) => (Array.isArray(value) ? value : value ? [value] : []))
    .filter((record) => record && typeof record === 'object');
}
function detachReferenceImages(information) {
  const sources = new Map();
  for (const record of referenceImageRecords(information)) {
    if (typeof record.source !== 'string') continue;
    const reference = crypto.createHash('sha256').update(record.source).digest('hex');
    sources.set(reference, record.source);
    record.sourceRef = reference;
    delete record.source;
  }
  return sources;
}
function separate(content) {
  const document = typeof content === 'string' ? JSON.parse(content) : structuredClone(content);
  const elements = document.elements || [],
    groups = document.groups || [],
    textures = document.textures || [];
  const identifiers = new Set();
  for (const node of [...groups, ...elements]) {
    const id = safeId(node.uid);
    if (identifiers.has(id)) throw new Error(`重複的元素識別器：${id}`);
    identifiers.add(id);
  }
  const textureIds = textures.map(textureId);
  if (new Set(textureIds).size !== textureIds.length) throw new Error('貼圖識別器重複，不能安全寫入操作記錄');
  const historyLimit =
    Number.isInteger(document.historyLimit) && document.historyLimit >= 0 && document.historyLimit <= 10000
      ? document.historyLimit
      : null;
  const animationMolangPreview = document.formatData?.animationMolangPreview;
  if (document.formatData) delete document.formatData.animationMolangPreview;
  delete document.elements;
  delete document.groups;
  delete document.textures;
  delete document.historyLimit;
  return {
    information: document,
    elements,
    groups,
    textures,
    projectSettings: {
      version: 1,
      historyLimit,
      ...(typeof animationMolangPreview === 'boolean' ? { animationMolangPreview } : {})
    },
    referenceImageSources: detachReferenceImages(document)
  };
}
function textureId(texture, index) {
  return safeId(texture.uuid || texture._uid || `texture_${index + 1}`);
}
function placementsFor(data) {
  const groups = new Map(data.groups.map((group) => [group.uid, group]));
  const placements = {};
  const visit = (uid, parent, index, ancestry = []) => {
    if (placements[uid]) return;
    placements[uid] = { parent, index, path: [...ancestry, uid] };
    const group = groups.get(uid);
    group?.children?.forEach((child, childIndex) => visit(child, uid, childIndex, [...ancestry, uid]));
  };
  (data.information.outliner || []).forEach((uid, index) => visit(uid, null, index));
  return placements;
}
function textureFields(asset) {
  if (!asset) return null;
  const fields = { ...asset };
  delete fields.source;
  if (Array.isArray(asset.layers))
    fields.layers = asset.layers.map((layer) => {
      const fields = { ...layer };
      delete fields.source;
      return fields;
    });
  return fields;
}
function textureChangeRecord(id, before, after) {
  const beforeLayers = new Map((before?.layers || []).map((layer) => [layer.uid, layer]));
  const afterLayers = new Map((after?.layers || []).map((layer) => [layer.uid, layer]));
  const layerChanges = {};
  const layerSourcePresence = {};
  for (const uid of new Set([...beforeLayers.keys(), ...afterLayers.keys()])) {
    const originalLayer = beforeLayers.get(uid),
      resultLayer = afterLayers.get(uid);
    const original = originalLayer?.source;
    const result = resultLayer?.source;
    layerSourcePresence[uid] = {
      before: Boolean(originalLayer && Object.hasOwn(originalLayer, 'source')),
      after: Boolean(resultLayer && Object.hasOwn(resultLayer, 'source'))
    };
    if (original !== result) layerChanges[uid] = createTextureDelta(original, result);
  }
  return {
    id,
    beforeFields: textureFields(before),
    afterFields: textureFields(after),
    image: createTextureDelta(before?.source, after?.source),
    layerChanges,
    layerSourcePresence,
    imageSourcePresence: {
      before: Boolean(before && Object.hasOwn(before, 'source')),
      after: Boolean(after && Object.hasOwn(after, 'source'))
    }
  };
}

function snapshotEntries(data, projectUuid, projectSettings, { operationIndex = [], mark, uvRemap } = {}) {
  data.information.projectUuid = projectUuid;
  const pointers = {},
    nodeHashes = {};
  const placements = placementsFor(data);
  const files = [
    ['project_uuid', Buffer.from(pretty(projectUuid))],
    ['project_settings', Buffer.from(pretty(projectSettings))],
    ['index_number', Buffer.from('1')],
    ['operation_index.json', Buffer.from(pretty(operationIndex))],
    ['project_information.json', Buffer.from(pretty(data.information))]
  ];
  if (mark) files.push(['history_marks', Buffer.from(pretty({ version: 1, marks: { 1: mark } }))]);
  for (const node of [...data.groups, ...data.elements]) {
    const folder = nodeFolder(node);
    pointers[node.uid] = { folder, local: 1 };
    nodeHashes[node.uid] = digest(node);
    files.push([
      `${folder}/1.json`,
      Buffer.from(
        pretty({
          identifier: node.uid,
          globalSequence: 1,
          previousSequence: null,
          operationId: 'core.project.create',
          directoryChanged: false,
          directory: placements[node.uid] || null,
          storageDirectory: folder,
          deleted: false,
          state: node
        })
      )
    ]);
    files.push([`${folder}/local_number`, Buffer.from('1')]);
    files.push([
      `${folder}/locator`,
      Buffer.from(
        pretty({
          identifier: node.uid,
          globalSequence: 1,
          local: 1,
          directory: placements[node.uid] || null,
          storageDirectory: folder
        })
      )
    ]);
    files.push([`${folder}/branch`, Buffer.from(pretty({ activeHead: 1, local: 1 }))]);
  }
  const textureIds = data.textures.map(textureId);
  const textureHashes = Object.fromEntries(
    data.textures.map((texture, index) => [textureIds[index], textureDigest(texture)])
  );
  data.textures.forEach((texture, index) =>
    files.push([`textures/${textureIds[index]}/current`, Buffer.from(pretty(texture))])
  );
  for (const [hash, source] of data.referenceImageSources)
    files.push([`reference_images/${hash}.txt`, Buffer.from(source)]);
  files.push([
    'transactions/1.json',
    Buffer.from(
      pretty({
        format: FORMAT,
        version: VERSION,
        sequence: 1,
        parent: null,
        operationId: 'core.project.create',
        ...(uvRemap ? { uvRemap } : {}),
        operationLabel: '導出的目前狀態',
        timestamp: new Date().toISOString(),
        information: data.information,
        elementOrder: data.elements.map((node) => node.uid),
        groupOrder: data.groups.map((node) => node.uid),
        textureIds,
        pointers,
        placements,
        nodeHashes,
        textureHashes,
        textureHashVersion: 2,
        changed: Object.keys(pointers),
        textureChanges: []
      })
    )
  ]);
  files.push([
    'current_state',
    Buffer.from(
      pretty({
        format: FORMAT,
        version: VERSION,
        status: 'complete',
        sequence: 1,
        lastCommitted: 1,
        activeHead: 1,
        previousCommitted: null
      })
    )
  ]);
  return files;
}

async function readSnapshotNodes(manifest, readRecord) {
  const seen = new Set();
  const order = [...manifest.groupOrder, ...manifest.elementOrder];
  for (const uid of order) {
    if (!manifest.pointers[uid] || seen.has(uid)) throw new Error(`元素索引損壞：${uid}`);
    seen.add(uid);
  }
  // Bound filesystem concurrency across the whole model, including the
  // group/element boundary, while keeping both serialized orders stable.
  const states = await mapLimited(order, 64, async (uid) => {
    const pointer = manifest.pointers[uid];
    const record = await readRecord(`${pointer.folder}/${pointer.local}.json`);
    if (
      !record ||
      record.deleted ||
      record.identifier !== uid ||
      record.state?.uid !== uid ||
      (manifest.nodeHashes?.[uid] && digest(record.state) !== manifest.nodeHashes[uid])
    ) {
      throw new Error(`元素快照損壞：${uid}`);
    }
    return record.state;
  });
  return { groups: states.slice(0, manifest.groupOrder.length), elements: states.slice(manifest.groupOrder.length) };
}

async function hydrateSnapshotReferenceImages(information, readSource) {
  const restored = structuredClone(information);
  const records = referenceImageRecords(restored).filter(
    (record) => record.sourceRef && typeof record.source !== 'string'
  );
  const references = [...new Set(records.map((record) => String(record.sourceRef)))];
  const pairs = await mapLimited(references, 8, async (reference) => {
    if (!/^[a-f0-9]{64}$/.test(reference)) throw new Error('參考圖索引損壞');
    const source = await readSource(`reference_images/${reference}.txt`);
    if (source === undefined) throw new Error(`參考圖文件缺失：${reference}`);
    if (crypto.createHash('sha256').update(source).digest('hex') !== reference) {
      throw new Error(`參考圖文件校驗失敗：${reference}`);
    }
    return [reference, source];
  });
  const sources = new Map(pairs);
  for (const record of records) {
    record.source = sources.get(String(record.sourceRef));
    delete record.sourceRef;
  }
  return restored;
}

async function readSnapshotTextures(manifest, readRecord) {
  return mapLimited(manifest.textureIds, 8, async (id) => {
    const texture = await readRecord(`textures/${id}/current`);
    if (!texture) throw new Error(`貼圖狀態損壞：${id}`);
    if (manifest.textureHashVersion === 2 && textureDigest(texture) !== manifest.textureHashes[id])
      throw new Error(`貼圖狀態校驗失敗：${id}`);
    return texture;
  });
}

class ProjectJournal {
  constructor(directory) {
    this.directory = directory;
    this.projectUuid = null;
    this.state = null;
    this.activeManifest = null;
    this.operationIndexHash = null;
    this.recoveryRequired = false;
    this.recentContents = new Map();
    this.historyPruned = new Set();
    this.historyMarks = {};
    this.projectSettings = { version: 1, historyLimit: null };
    this.lastCheckoutChangedUids = [];
    this.lastCheckoutTextureChanged = true;
  }
  rememberContent(sequence, content) {
    const document = typeof content === 'string' ? JSON.parse(content) : structuredClone(content);
    if (this.projectSettings.historyLimit === null) delete document.historyLimit;
    else document.historyLimit = this.projectSettings.historyLimit;
    if (typeof this.projectSettings.animationMolangPreview === 'boolean') {
      document.formatData ||= {};
      document.formatData.animationMolangPreview = this.projectSettings.animationMolangPreview;
    }
    const serialized = JSON.stringify({ ...document, projectUuid: this.projectUuid });
    this.recentContents.delete(sequence);
    this.recentContents.set(sequence, serialized);
    while (this.recentContents.size > 6) this.recentContents.delete(this.recentContents.keys().next().value);
    return serialized;
  }
  file(relative) {
    const root = path.resolve(this.directory);
    const target = path.resolve(root, relative);
    if (target !== root && !target.startsWith(`${root}${path.sep}`)) throw new Error('操作記錄包含不安全的文件路徑');
    return target;
  }
  async initialize(content, operationId = 'core.project.create', operationIndex = []) {
    let existingFiles = [];
    try {
      existingFiles = await fs.readdir(this.directory);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    if (existingFiles.includes('current_state') || existingFiles.includes('current_state.previous')) return this.load();
    if (existingFiles.length) throw new Error('工作目錄已有未完成的記錄，不能覆寫初始化；請保留原目錄以便恢復');
    const data = separate(content);
    this.projectSettings = data.projectSettings;
    this.projectUuid = validProjectUuid(data.information.projectUuid)
      ? data.information.projectUuid.toLowerCase()
      : crypto.randomUUID();
    data.information.projectUuid = this.projectUuid;
    const placements = placementsFor(data);
    await fs.mkdir(this.directory, { recursive: true });
    // Windows can reject concurrent recursive mkdir calls when many new
    // snapshots share an ancestor that has not been created yet.
    for (const branch of [
      'elements/groups',
      'elements/geometric/cubes',
      'elements/geometric/locators',
      'elements/geometric/shapes',
      'textures'
    ]) {
      await fs.mkdir(this.file(branch), { recursive: true });
    }
    await writeJson(this.file('project_uuid'), this.projectUuid);
    await writeJson(this.file('project_settings'), this.projectSettings);
    await this.writeReferenceImages(data.referenceImageSources);
    const pointers = {};
    const nodeHashes = {};
    const initialNodes = [...data.groups, ...data.elements];
    for (const node of initialNodes) {
      const folder = nodeFolder(node);
      pointers[node.uid] = { folder, local: 1 };
      nodeHashes[node.uid] = digest(node);
    }
    await mapLimited(initialNodes, 16, async (node) => {
      const folder = pointers[node.uid].folder;
      await writeJson(this.file(`${folder}/1.json`), {
        identifier: node.uid,
        globalSequence: 1,
        previousSequence: null,
        operationId,
        directoryChanged: false,
        directory: placements[node.uid] || null,
        storageDirectory: folder,
        deleted: false,
        state: node
      });
      await writeJson(this.file(`${folder}/local_number`), 1);
    });
    const textureIds = [];
    const textureHashes = {};
    for (const [index, texture] of data.textures.entries()) {
      const id = textureId(texture, index);
      textureIds.push(id);
      textureHashes[id] = textureDigest(texture);
    }
    await mapLimited(data.textures, 8, (texture, index) =>
      writeJson(this.file(`textures/${textureIds[index]}/current`), texture)
    );
    const manifest = {
      format: FORMAT,
      version: VERSION,
      sequence: 1,
      parent: null,
      operationId,
      operationLabel: '建立項目',
      timestamp: new Date().toISOString(),
      information: data.information,
      elementOrder: data.elements.map((node) => node.uid),
      groupOrder: data.groups.map((node) => node.uid),
      textureIds,
      pointers,
      placements,
      nodeHashes,
      textureHashes,
      textureHashVersion: 2,
      changed: Object.keys(pointers),
      textureChanges: []
    };
    await writeJson(this.file('transactions/1.json'), manifest);
    this.state = {
      format: FORMAT,
      version: VERSION,
      status: 'complete',
      sequence: 1,
      lastCommitted: 1,
      activeHead: 1,
      previousCommitted: null
    };
    await writeJson(this.file('index_number'), 1);
    await writeJson(this.file('current_state'), this.state);
    await writeJson(this.file('project_information.json'), data.information);
    await writeJson(this.file('operation_index.json'), operationIndex);
    this.operationIndexHash = digest(operationIndex);
    this.activeManifest = manifest;
    await this.writeNodePointers(manifest);
    this.rememberContent(1, content);
    return this;
  }
  async load() {
    if (!this.historyImport)
      this.historyImport = await resumeJournalImport(this.directory, (progress) => this.onHistoryProgress?.(progress));
    const state = await readJson(this.file('current_state'));
    const previous = await readJson(this.file('current_state.previous'));
    this.state = state?.format === FORMAT ? state : previous?.format === FORMAT ? previous : null;
    if (!this.state) throw new Error('項目狀態文件損壞，且找不到上一個完成狀態');
    if (this.state.status !== 'complete') {
      this.state.sequence = this.state.lastCommitted;
      this.state.status = 'complete';
    }
    delete this.state.targetHead;
    delete this.state.operationId;
    const pruned = await readJson(this.file('history_pruned'), []);
    if (!Array.isArray(pruned) || pruned.some((id) => !Number.isInteger(id) || id < 1)) throw Error('歷史刪除索引損壞');
    this.historyPruned = new Set(pruned);
    this.historyMarks = await readHistoryMarks(this);
    this.activeManifest = await this.manifest(this.state.activeHead);
    const settings = await this.readRecord('project_settings');
    const historyLimit = settings ? settings.historyLimit : this.activeManifest.information.historyLimit;
    const animationMolangPreview =
      settings?.animationMolangPreview ?? this.activeManifest.information.formatData?.animationMolangPreview;
    this.projectSettings = {
      ...(settings || {}),
      version: 1,
      historyLimit: Number.isInteger(historyLimit) && historyLimit >= 0 && historyLimit <= 10000 ? historyLimit : null,
      ...(typeof animationMolangPreview === 'boolean' ? { animationMolangPreview } : {})
    };
    if (!settings) await writeJson(this.file('project_settings'), this.projectSettings);
    const storedUuid = await readJson(this.file('project_uuid'));
    this.projectUuid = validProjectUuid(storedUuid)
      ? storedUuid.toLowerCase()
      : validProjectUuid(this.activeManifest.information.projectUuid)
        ? this.activeManifest.information.projectUuid.toLowerCase()
        : crypto.randomUUID();
    if (storedUuid !== this.projectUuid) await writeJson(this.file('project_uuid'), this.projectUuid);
    this.operationIndexHash = digest(await readJson(this.file('operation_index.json'), []));
    await this.recoverPendingTextures();
    await this.content();
    if (this.state.pointerSyncFrom) {
      const previousManifest = await this.readRecord(`transactions/${this.state.pointerSyncFrom}.json`);
      if (previousManifest?.format === FORMAT) await this.syncNodePointers(this.activeManifest, previousManifest);
      else await this.writeNodePointers(this.activeManifest);
      delete this.state.pointerSyncFrom;
    }
    await writeJson(this.file('project_information.json'), this.activeManifest.information);
    await writeJson(this.file('current_state'), this.state);
    this.recoveryRequired = false;
    this.historyImport?.start();
    const importing = this.historyImport;
    importing?.done.then(
      () => {
        if (this.historyImport === importing) this.historyImport = null;
      },
      () => {}
    );
    return this;
  }
  async readRecord(relative, fallback = null) {
    const imported = this.historyImport?.read(relative);
    return imported === undefined ? readJson(this.file(relative), fallback) : imported;
  }
  async finishHistoryImport() {
    if (!this.historyImport) return;
    this.historyImport.start();
    await this.historyImport.done;
    this.historyImport = null;
  }
  async dispose() {
    await this.historyImport?.cancel();
  }
  async ensureReady() {
    if (this.recoveryRequired) await this.load();
    const diskState = await readJson(this.file('current_state'));
    if (
      !diskState ||
      diskState.activeHead !== this.state?.activeHead ||
      diskState.lastCommitted !== this.state?.lastCommitted ||
      diskState.status !== 'complete'
    ) {
      throw new Error('工作記錄已被其他視窗修改或移除。已停止寫入以保護目前模型，請先保留此視窗');
    }
    // Never silently recreate a deleted working directory from an in-memory
    // head: that creates transaction 2+ without the initial transaction.
    await this.manifest(this.state.activeHead);
  }
  async manifest(sequence) {
    if (this.historyPruned.has(Number(sequence))) throw Error('歷史節點已刪除');
    const data = await this.readRecord(`transactions/${Number(sequence)}.json`);
    if (!data || data.format !== FORMAT || data.sequence !== Number(sequence)) {
      throw new Error(`操作 ${sequence} 的記錄缺失或損壞；目前模型未變更，無法跨越這筆記錄撤回`);
    }
    if (data.parent !== null && (!Number.isInteger(data.parent) || data.parent < 1 || data.parent >= data.sequence)) {
      throw new Error(`操作 ${sequence} 的父記錄無效`);
    }
    // A committed removal index can precede physical manifest cleanup. Treat
    // a severed parent as a checkpoint-backed root even after a hard exit.
    return this.historyPruned.has(data.parent)
      ? { ...data, parent: null, historyParent: data.parent, textureChanges: [] }
      : data;
  }
  async writeNodePointers(manifest, affectedUids = Object.keys(manifest.pointers), previousManifest = null) {
    await mapLimited(affectedUids, 16, async (uid) => {
      const pointer = manifest.pointers[uid];
      if (!pointer) {
        const previous = previousManifest?.pointers?.[uid];
        if (!previous) return;
        await writeJsonPair(
          this.file(`${previous.folder}/locator`),
          {
            identifier: uid,
            globalSequence: manifest.globalSequence || manifest.sequence,
            local: null,
            directory: null,
            storageDirectory: previous.folder,
            deleted: true
          },
          this.file(`${previous.folder}/branch`),
          { activeHead: manifest.sequence, local: null, deleted: true }
        );
        return;
      }
      const previous = previousManifest?.pointers?.[uid];
      if (previous && previous.folder !== pointer.folder) {
        await writeJsonPair(
          this.file(`${previous.folder}/locator`),
          {
            identifier: uid,
            globalSequence: manifest.globalSequence || manifest.sequence,
            local: null,
            directory: null,
            storageDirectory: previous.folder,
            deleted: true
          },
          this.file(`${previous.folder}/branch`),
          { activeHead: manifest.sequence, local: null, deleted: true }
        );
      }
      const data = {
        identifier: uid,
        globalSequence: manifest.globalSequence || manifest.sequence,
        local: pointer.local,
        directory: manifest.placements?.[uid] || null,
        storageDirectory: pointer.folder
      };
      // The committed state carries pointerSyncFrom until both small files
      // finish. They are independent and recovery repairs either one after a
      // crash, so do not serialize two fsyncs for every edited Cube.
      await writeJsonPair(this.file(`${pointer.folder}/locator`), data, this.file(`${pointer.folder}/branch`), {
        activeHead: manifest.sequence,
        local: pointer.local
      });
    });
  }
  async syncNodePointers(manifest, previousManifest) {
    const affected = new Set();
    for (const uid of new Set([...Object.keys(previousManifest.pointers), ...Object.keys(manifest.pointers)])) {
      if (
        comparable(previousManifest.pointers[uid]) !== comparable(manifest.pointers[uid]) ||
        comparable(previousManifest.placements?.[uid]) !== comparable(manifest.placements?.[uid])
      )
        affected.add(uid);
    }
    await this.writeNodePointers(manifest, affected, previousManifest);
  }
  async recoverPendingTextures() {
    let textureFolders = [];
    try {
      textureFolders = await fs.readdir(this.file('textures'), { withFileTypes: true });
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    for (const entry of textureFolders) {
      if (!entry.isDirectory()) continue;
      const id = entry.name;
      const next = this.file(`textures/${id}/next`);
      const pending = await readJson(next);
      if (!pending) continue;
      const latest =
        pending.sequence === this.activeManifest.sequence &&
        (pending.purpose === 'checkout' || this.activeManifest.textureChanges?.includes(id));
      if (latest && pending.texture) await writeJson(this.file(`textures/${id}/current`), pending.texture);
      else if (latest) await fs.rm(this.file(`textures/${id}/current`), { force: true });
      await fs.rm(next, { force: true });
    }
  }
  async readNodes(manifest) {
    return readSnapshotNodes(manifest, (relative) => this.readRecord(relative));
  }
  async writeReferenceImages(sources) {
    await mapLimited([...sources], 8, async ([reference, source]) => {
      const filename = this.file(`reference_images/${reference}.txt`);
      try {
        await fs.access(filename);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        await atomicWrite(filename, source);
      }
    });
  }
  async hydrateReferenceImages(information) {
    return hydrateSnapshotReferenceImages(information, async (relative) => {
      const pending = this.historyImport?.readBytes(relative);
      if (pending) return pending.toString('utf8');
      try {
        return await fs.readFile(this.file(relative), 'utf8');
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        return undefined;
      }
    });
  }
  async content() {
    const manifest = this.activeManifest;
    this.validateManifestNodePointers(manifest);
    const cached = this.recentContents.get(manifest.sequence);
    if (cached) return cached;
    const { elements, groups } = await this.readNodes(manifest);
    const textures = await readSnapshotTextures(manifest, (relative) => readJson(this.file(relative)));
    return this.rememberContent(manifest.sequence, {
      ...(await this.hydrateReferenceImages(manifest.information)),
      projectUuid: this.projectUuid,
      elements,
      groups,
      textures
    });
  }
  validateManifestNodePointers(manifest) {
    const listed = [...manifest.groupOrder, ...manifest.elementOrder];
    if (new Set(listed).size !== listed.length || listed.some((uid) => !manifest.pointers?.[uid]))
      throw new Error('元素索引損壞');
  }
  async validateNodeSnapshots(manifest, uids) {
    const states = await mapLimited(
      uids.filter((uid) => manifest.pointers[uid]),
      64,
      async (uid) => {
        const pointer = manifest.pointers[uid];
        const record = await this.readRecord(`${pointer.folder}/${pointer.local}.json`);
        if (
          !record ||
          record.deleted ||
          record.identifier !== uid ||
          record.state?.uid !== uid ||
          (manifest.nodeHashes?.[uid] && digest(record.state) !== manifest.nodeHashes[uid])
        ) {
          throw new Error(`元素快照損壞：${uid}`);
        }
        return [uid, record.state];
      }
    );
    return new Map(states);
  }
  async commit(
    content,
    operationId,
    operationLabel = operationId,
    operationIndex = [],
    requestId = null,
    uvRemap = null
  ) {
    await this.ensureReady();
    // A lost IPC reply must not turn a retry into a second history operation.
    if (requestId && this.activeManifest?.requestId === requestId)
      return {
        changed: true,
        sequence: this.activeManifest.sequence,
        globalSequence: this.activeManifest.globalSequence
      };
    try {
      return await this.commitTransaction(content, operationId, operationLabel, operationIndex, requestId, uvRemap);
    } catch (error) {
      this.recoveryRequired = true;
      throw error;
    }
  }
  async commitTransaction(content, operationId, operationLabel, operationIndex, requestId = null, uvRemap = null) {
    if (!/^[a-z][a-z0-9_.-]*$/.test(operationId)) throw new Error('操作 ID 不合法');
    if (uvRemap) validateUvRemap(uvRemap);
    const data = separate(content);
    data.information.projectUuid = this.projectUuid;
    const placements = placementsFor(data);
    // Assets are immutable and content-addressed. Persist new ones before the
    // transaction becomes pending; a crash can leave only harmless orphans.
    await this.writeReferenceImages(data.referenceImageSources);
    const old = this.activeManifest;
    const nextNodes = [...data.groups, ...data.elements];
    const nextUids = new Set(nextNodes.map((node) => node.uid));
    const nodeHashes = Object.fromEntries(nextNodes.map((node) => [node.uid, digest(node)]));
    const changed = nextNodes.filter(
      (node) =>
        nodeHashes[node.uid] !== old.nodeHashes?.[node.uid] ||
        comparable(placements[node.uid]) !== comparable(old.placements?.[node.uid])
    );
    const removed = Object.keys(old.pointers).filter((uid) => !nextUids.has(uid));
    const textureIds = data.textures.map(textureId);
    const textureHashes = Object.fromEntries(
      data.textures.map((texture, index) => [textureIds[index], textureDigest(texture)])
    );
    const textureChanges = [];
    for (const [index, texture] of data.textures.entries()) {
      const id = textureIds[index];
      if (old.textureHashVersion !== 2 || textureHashes[id] !== old.textureHashes?.[id]) {
        const previous = old.textureIds.includes(id) ? await readJson(this.file(`textures/${id}/current`)) : null;
        if (old.textureIds.includes(id) && !previous) throw new Error(`貼圖狀態損壞：${id}`);
        if (textureHashes[id] !== textureDigest(previous))
          textureChanges.push({ id, before: previous, after: texture });
      }
    }
    for (const id of old.textureIds) {
      if (textureIds.includes(id)) continue;
      textureChanges.push({ id, before: await readJson(this.file(`textures/${id}/current`)), after: null });
    }
    const metadataChanged =
      comparableInformation(data.information) !== comparableInformation(old.information) ||
      comparable(data.elements.map((node) => node.uid)) !== comparable(old.elementOrder) ||
      comparable(data.groups.map((node) => node.uid)) !== comparable(old.groupOrder) ||
      comparable(textureIds) !== comparable(old.textureIds);
    if (!changed.length && !removed.length && !textureChanges.length && !metadataChanged)
      return { changed: false, sequence: old.sequence };
    const sequence = Math.max(Number(await readJson(this.file('index_number'), 1)) || 1, this.state.lastCommitted) + 1;
    const transactional = changed.length + removed.length + textureChanges.length > 1;
    const globalSequence = `${sequence}${transactional ? '_T' : ''}`;
    await writeJson(this.file('index_number'), sequence);
    const pending = {
      ...this.state,
      status: 'in_progress',
      sequence,
      operationId,
      previousCommitted: this.state.lastCommitted,
      lastCommitted: this.state.lastCommitted
    };
    await writeJson(this.file('current_state.previous'), this.state);
    await writeJson(this.file('current_state'), pending);
    const pointers = { ...old.pointers };
    const nodeWrites = [
      ...changed.map((node) => ({ node, uid: node.uid, removed: false })),
      ...removed.map((uid) => ({ uid, removed: true }))
    ];
    const writtenNodes = await mapLimited(nodeWrites, 16, async ({ node, uid, removed: isRemoved }) => {
      if (isRemoved) {
        const previous = old.pointers[uid],
          local = await this.nextLocalIndex(previous.folder);
        await writeJson(this.file(`${previous.folder}/${local}.json`), {
          identifier: uid,
          globalSequence,
          previousSequence: old.sequence,
          operationId,
          directoryChanged: true,
          directory: null,
          storageDirectory: previous.folder,
          deleted: true,
          state: null
        });
        return { uid, removed: true, snapshot: { folder: previous.folder, local } };
      }
      const folder = nodeFolder(node);
      const previous = old.pointers[uid];
      const local = await this.nextLocalIndex(folder);
      const directoryChanged = Boolean(
        previous && (previous.folder !== folder || comparable(placements[uid]) !== comparable(old.placements?.[uid]))
      );
      await writeJson(this.file(`${folder}/${local}.json`), {
        identifier: uid,
        globalSequence,
        previousSequence: old.sequence,
        operationId,
        directoryChanged,
        directory: placements[uid] || null,
        storageDirectory: folder,
        deleted: false,
        state: node
      });
      return { uid, pointer: { folder, local }, snapshot: { folder, local } };
    });
    const affected = writtenNodes.map((record) => record.uid);
    for (const record of writtenNodes) {
      if (record.removed) delete pointers[record.uid];
      else pointers[record.uid] = record.pointer;
    }
    await mapLimited(textureChanges, 8, async (change) => {
      const { id, before, after } = change;
      await writeJson(this.file(`textures/${id}/next`), { sequence, purpose: 'commit', texture: after });
      const delta = textureChangeRecord(id, before, after);
      await writeJson(this.file(`texture_changes/${sequence}/${id}.json`), delta);
    });
    const uvRemapReference = await writeUvRemap(this, uvRemap, sequence, old.sequence, writeJson);
    const manifest = {
      format: FORMAT,
      version: VERSION,
      sequence,
      globalSequence,
      parent: old.sequence,
      ...(uvRemapReference ? { uvRemap: uvRemapReference } : {}),
      operationId,
      operationLabel,
      ...(requestId ? { requestId } : {}),
      timestamp: new Date().toISOString(),
      information: data.information,
      elementOrder: data.elements.map((node) => node.uid),
      groupOrder: data.groups.map((node) => node.uid),
      textureIds,
      pointers,
      placements,
      nodeHashes,
      textureHashes,
      textureHashVersion: 2,
      changed: affected,
      writtenSnapshots: writtenNodes.map((record) => record.snapshot),
      textureChanges: textureChanges.map((change) => change.id)
    };
    await writeJson(this.file(`transactions/${sequence}.json`), manifest);
    this.state = {
      format: FORMAT,
      version: VERSION,
      status: 'complete',
      sequence,
      lastCommitted: sequence,
      activeHead: sequence,
      previousCommitted: old.sequence,
      pointerSyncFrom: old.sequence,
      redoHeads: []
    };
    await writeJson(this.file('current_state'), this.state);
    this.activeManifest = manifest;
    for (const { id } of textureChanges) {
      const next = await readJson(this.file(`textures/${id}/next`));
      if (next.texture) await writeJson(this.file(`textures/${id}/current`), next.texture);
      else await fs.rm(this.file(`textures/${id}/current`), { force: true });
      await fs.rm(this.file(`textures/${id}/next`), { force: true });
    }
    await writeJson(this.file('project_information.json'), data.information);
    if (operationIndex.length) {
      const indexHash = digest(operationIndex);
      if (indexHash !== this.operationIndexHash) {
        await writeJson(this.file('operation_index.json'), operationIndex);
        this.operationIndexHash = indexHash;
      }
    }
    await this.writeNodePointers(manifest, affected, old);
    delete this.state.pointerSyncFrom;
    await writeJson(this.file('current_state'), this.state);
    this.rememberContent(sequence, content);
    return { changed: true, sequence, globalSequence };
  }
  async nextLocalIndex(folder) {
    const file = this.file(`${folder}/local_number`);
    const cached = Number(await readJson(file, 0)) || 0;
    let maximum = cached;
    if (!cached) {
      try {
        for (const name of await fs.readdir(this.file(folder))) {
          const match = /^(\d+)\.json$/.exec(name);
          if (match) maximum = Math.max(maximum, Number(match[1]));
        }
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
    await writeJson(file, maximum + 1);
    return maximum + 1;
  }
  async checkout(targetSequence, { redoHeads = [] } = {}) {
    await this.ensureReady();
    try {
      return await this.checkoutTransaction(targetSequence, redoHeads);
    } catch (error) {
      this.recoveryRequired = true;
      throw error;
    }
  }
  async checkoutTransaction(targetSequence, redoHeads) {
    const target = await this.manifest(targetSequence);
    if (target.sequence === this.activeManifest.sequence) {
      this.lastCheckoutChangedUids = [];
      this.lastCheckoutTextureChanged = false;
      return this.content();
    }
    const previousManifest = this.activeManifest;
    const changedUids = [
      ...new Set([...Object.keys(previousManifest.nodeHashes || {}), ...Object.keys(target.nodeHashes || {})])
    ].filter(
      (uid) =>
        previousManifest.nodeHashes?.[uid] !== target.nodeHashes?.[uid] ||
        comparable(previousManifest.placements?.[uid]) !== comparable(target.placements?.[uid])
    );
    // Texture patches carry both old and new pixels, so navigating a branch
    // never needs to recompute from the original image.
    const { backward, forward, shared } = await historyRoute(this, this.activeManifest, target);
    this.validateManifestNodePointers(target);
    const cachedTarget = this.recentContents.get(target.sequence);
    const cachedData = cachedTarget ? JSON.parse(cachedTarget) : null;
    const activeCached = this.recentContents.get(previousManifest.sequence);
    const activeData = activeCached && !cachedData ? JSON.parse(activeCached) : null;
    const sparseRestore = !cachedData && activeData && changedUids.length <= 128;
    const changedStates = cachedData || sparseRestore ? await this.validateNodeSnapshots(target, changedUids) : null;
    // A recent target is already materialized. After reopening a project, the
    // active head is materialized, so reconstruct an adjacent undo from just
    // the changed node files instead of reading every unchanged Cube again.
    const targetNodes = cachedData
      ? { elements: cachedData.elements, groups: cachedData.groups }
      : sparseRestore
        ? (() => {
            const activeNodes = new Map([...activeData.groups, ...activeData.elements].map((node) => [node.uid, node]));
            const node = (uid) => {
              const state = changedStates.get(uid) || activeNodes.get(uid);
              if (!state || state.uid !== uid || !target.pointers[uid]) throw new Error(`元素索引損壞：${uid}`);
              return state;
            };
            return { groups: target.groupOrder.map(node), elements: target.elementOrder.map(node) };
          })()
        : await this.readNodes(target);
    const textureStates = new Map();
    if (cachedData && target.textureHashVersion === 2 && previousManifest.textureHashVersion === 2) {
      // A materialized recent target already contains the exact old pixels.
      // Validate them below, then stage only changed textures; replaying every
      // delta here defeated the backend cache for large layered textures.
      const cachedTextures = new Map(target.textureIds.map((id, index) => [id, cachedData.textures[index]]));
      for (const id of new Set([...previousManifest.textureIds, ...target.textureIds]))
        if (previousManifest.textureHashes[id] !== target.textureHashes[id])
          textureStates.set(id, cachedTextures.get(id) || null);
    } else {
      if (!shared)
        for (const [id, texture] of await readHistoryTextureRoot(this, forward[0])) textureStates.set(id, texture);
      if (shared) for (const manifest of backward) await this.applyTextureChange(manifest, 'before', textureStates);
      for (const manifest of shared ? forward : forward.slice(1))
        await this.applyTextureChange(manifest, 'after', textureStates);
    }
    const textureChanged =
      textureStates.size > 0 ||
      comparable(previousManifest.textureIds) !== comparable(target.textureIds) ||
      comparable(previousManifest.information.textureGroups) !== comparable(target.information.textureGroups);
    const targetTextures = [];
    for (let index = 0; index < target.textureIds.length; index++) {
      const id = target.textureIds[index];
      const activeTextureIndex = activeData ? previousManifest.textureIds.indexOf(id) : -1;
      const cachedUnchanged = !textureStates.has(id) && (cachedData || activeTextureIndex >= 0);
      const texture = textureStates.has(id)
        ? textureStates.get(id)
        : cachedData
          ? cachedData.textures[index]
          : activeTextureIndex >= 0
            ? activeData.textures[activeTextureIndex]
            : await readJson(this.file(`textures/${id}/current`));
      if (
        !texture ||
        (!cachedUnchanged && target.textureHashVersion === 2 && target.textureHashes[id] !== textureDigest(texture))
      ) {
        throw new Error(`貼圖還原校驗失敗：${id}`);
      }
      targetTextures.push(texture);
    }
    await writeJson(this.file('current_state.previous'), this.state);
    await writeJson(this.file('current_state'), { ...this.state, status: 'checking_out', targetHead: target.sequence });
    await mapLimited([...textureStates], 8, async ([id, texture]) =>
      writeJson(this.file(`textures/${id}/next`), {
        sequence: target.sequence,
        purpose: 'checkout',
        texture
      })
    );
    this.state = {
      ...this.state,
      activeHead: target.sequence,
      status: 'complete',
      pointerSyncFrom: this.activeManifest.sequence,
      redoHeads
    };
    await writeJson(this.file('current_state'), this.state);
    await mapLimited([...textureStates], 8, async ([id, texture]) => {
      if (texture) await writeJson(this.file(`textures/${id}/current`), texture);
      else await fs.rm(this.file(`textures/${id}/current`), { force: true });
      await fs.rm(this.file(`textures/${id}/next`), { force: true });
    });
    this.activeManifest = target;
    await writeJson(this.file('project_information.json'), target.information);
    await this.syncNodePointers(target, previousManifest);
    delete this.state.pointerSyncFrom;
    await writeJson(this.file('current_state'), this.state);
    this.lastCheckoutChangedUids = changedUids;
    this.lastCheckoutTextureChanged = textureChanged;
    // readNodes and the texture checks above already reconstructed the target.
    // Re-reading every cube from disk here doubled the cost of the first undo.
    return this.rememberContent(target.sequence, {
      ...(await this.hydrateReferenceImages(target.information)),
      projectUuid: this.projectUuid,
      ...targetNodes,
      textures: targetTextures
    });
  }
  async navigate(direction) {
    await this.ensureReady();
    if (direction === 'undo') {
      if (!this.activeManifest.parent) return null;
      const redoHeads = [...(this.state.redoHeads || []), this.activeManifest.sequence];
      return {
        sequence: this.activeManifest.parent,
        content: await this.checkout(this.activeManifest.parent, { redoHeads }),
        changedUids: this.lastCheckoutChangedUids,
        textureChanged: this.lastCheckoutTextureChanged
      };
    }
    if (direction === 'redo') {
      const redoHeads = [...(this.state.redoHeads || [])];
      if (redoHeads.length) {
        const sequence = redoHeads.pop();
        const child = await this.manifest(sequence);
        if (child.parent !== this.activeManifest.sequence) throw new Error('重做分支與目前記錄不一致');
        return {
          sequence,
          content: await this.checkout(sequence, { redoHeads }),
          changedUids: this.lastCheckoutChangedUids,
          textureChanged: this.lastCheckoutTextureChanged
        };
      }
      const maximum =
        Number(await readJson(this.file('index_number'), this.state.lastCommitted)) || this.state.lastCommitted;
      for (let sequence = maximum; sequence > this.activeManifest.sequence; sequence--) {
        if (this.historyPruned.has(sequence)) continue;
        const child = await this.readRecord(`transactions/${sequence}.json`);
        if (child?.parent === this.activeManifest.sequence && sequence <= this.state.lastCommitted) {
          return {
            sequence,
            content: await this.checkout(sequence),
            changedUids: this.lastCheckoutChangedUids,
            textureChanged: this.lastCheckoutTextureChanged
          };
        }
      }
      return null;
    }
    throw new Error('未知的操作樹方向');
  }
  async applyTextureChange(manifest, direction, textureStates) {
    await mapLimited(manifest.textureChanges || [], 8, async (id) => {
      const delta = await this.readRecord(`texture_changes/${manifest.sequence}/${id}.json`);
      if (!delta) throw new Error(`貼圖差異缺失：${manifest.sequence}/${id}`);
      const current = textureStates.has(id)
        ? textureStates.get(id)
        : await readJson(this.file(`textures/${id}/current`));
      const fields = direction === 'before' ? delta.beforeFields : delta.afterFields;
      if (!fields) {
        textureStates.set(id, null);
        return;
      }
      const source = applyTextureDelta(current?.source, delta.image, direction);
      const currentLayers = new Map((current?.layers || []).map((layer) => [layer.uid, layer]));
      const layers = fields.layers?.map((layer) => {
        const patch = delta.layerChanges?.[layer.uid];
        const previous = currentLayers.get(layer.uid);
        const source = patch ? applyTextureDelta(previous?.source, patch, direction) : previous?.source;
        // Groups have no image source. Adding source:null changes the stored
        // snapshot and makes the whole texture fail its undo checksum.
        const present =
          delta.layerSourcePresence?.[layer.uid]?.[direction] ??
          (layer.type === 'group'
            ? false
            : Boolean(previous && Object.hasOwn(previous, 'source')) || patch !== undefined);
        return present ? { ...layer, source } : layer;
      });
      const sourcePresent =
        delta.imageSourcePresence?.[direction] ?? Boolean(current && Object.hasOwn(current, 'source'));
      textureStates.set(id, {
        ...fields,
        ...(sourcePresent ? { source } : {}),
        ...(Array.isArray(layers) ? { layers } : {})
      });
    });
  }
  async compactHistory(limit) {
    return compactHistory(this, limit, { writeJson, readJson, textureDigest });
  }
  async setHistoryLimit(historyLimit) {
    if (historyLimit !== null && (!Number.isInteger(historyLimit) || historyLimit < 0 || historyLimit > 10000))
      throw Error('歷史上限必須是 0–10000 筆操作');
    await this.ensureReady();
    const settings = { ...this.projectSettings, historyLimit };
    await writeJson(this.file('project_settings'), settings);
    this.projectSettings = settings;
    // Refresh the bounded materialized cache once when the setting changes,
    // keeping ordinary undo on its existing fast path.
    for (const [sequence, content] of this.recentContents) {
      const document = JSON.parse(content);
      if (historyLimit === null) delete document.historyLimit;
      else document.historyLimit = historyLimit;
      this.recentContents.set(sequence, JSON.stringify(document));
    }
    return { ...settings };
  }
  async historyGraph() {
    return historyGraph(this, await historyRecords(this, { tolerateDamaged: true }));
  }
  async setMolangPreview(value) {
    if (typeof value !== 'boolean') throw Error('Invalid Molang preview setting');
    await this.ensureReady();
    const settings = { ...this.projectSettings, animationMolangPreview: value };
    await writeJson(this.file('project_settings'), settings);
    this.projectSettings = settings;
    for (const [sequence, content] of [...this.recentContents]) this.rememberContent(sequence, content);
    return { ...settings };
  }
  async uvRemapFile(sequence) {
    return uvRemapFile(this, sequence);
  }
  async setHistoryMark(sequence, mark) {
    return setHistoryMark(this, sequence, mark, writeJson);
  }
  async pruneHistoryBranch(sequence, { single = false } = {}) {
    return pruneHistoryBranch(this, sequence, { writeJson, readJson, textureDigest }, single);
  }
  async currentSnapshotEntries(currentContent = null) {
    const data = separate(currentContent || (await this.content()));
    const entries = snapshotEntries(data, this.projectUuid, this.projectSettings, {
      operationIndex: await readJson(this.file('operation_index.json'), []),
      mark: this.historyMarks[this.activeManifest.sequence],
      uvRemap: this.activeManifest.uvRemap
    });
    entries.push(...(await uvRemapArchiveEntries(this)));
    return entries;
  }
  static packSnapshot(content) {
    const data = separate(content);
    const projectUuid = validProjectUuid(data.information.projectUuid)
      ? data.information.projectUuid.toLowerCase()
      : crypto.randomUUID();
    return packArchive(snapshotEntries(data, projectUuid, data.projectSettings));
  }
  async archive(filePath, { includeHistory = true, markSaved = true, currentContent = null } = {}) {
    await this.finishHistoryImport();
    await this.ensureReady();
    await this.content();
    const files = includeHistory ? [] : await this.currentSnapshotEntries(currentContent);
    const archivePaths = [];
    const visit = async (directory) => {
      for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
        const absolute = path.join(directory, entry.name);
        if (entry.isDirectory()) await visit(absolute);
        else if (
          entry.isFile() &&
          !entry.name.endsWith('.tmp') &&
          ![HISTORY_ARCHIVE, HISTORY_MARKER].includes(entry.name)
        )
          archivePaths.push(absolute);
      }
    };
    if (includeHistory) {
      await visit(this.directory);
      for (const file of await mapLimited(archivePaths, 16, async (absolute) => [
        path.relative(this.directory, absolute).replace(/\\/g, '/'),
        await fs.readFile(absolute)
      ]))
        files.push(file);
      if (currentContent) {
        const palettes = separate(currentContent).information.palettes || [];
        const currentManifest = `transactions/${this.activeManifest.sequence}.json`;
        for (const entry of files) {
          if (entry[0] !== currentManifest && entry[0] !== 'project_information.json') continue;
          const record = JSON.parse(entry[1].toString('utf8'));
          if (entry[0] === currentManifest) record.information.palettes = palettes;
          else record.palettes = palettes;
          entry[1] = Buffer.from(pretty(record));
        }
      }
    }
    // saved_state contains a machine-local path and is reconstructed on open.
    for (let index = files.length - 1; index >= 0; index--)
      if (['saved_state', 'workspace_state'].includes(files[index][0])) files.splice(index, 1);
    // Older working journals may still contain inline copies in historical
    // manifests. Compact them in the archive without rewriting live history.
    const archivedNames = new Set(files.map(([name]) => name));
    const archivedSources = new Map();
    for (const entry of files) {
      const [name, bytes] = entry;
      if (!/^transactions\/\d+\.json$/.test(name) && name !== 'project_information.json') continue;
      const data = JSON.parse(bytes.toString('utf8'));
      const information = name === 'project_information.json' ? data : data.information;
      if (!information) continue;
      const sources = detachReferenceImages(information);
      if (!sources.size) continue;
      for (const [reference, source] of sources) archivedSources.set(reference, source);
      entry[1] = Buffer.from(pretty(data));
    }
    for (const [reference, source] of archivedSources) {
      const name = `reference_images/${reference}.txt`;
      if (!archivedNames.has(name)) files.push([name, Buffer.from(source)]);
    }
    // Keep current state together so indexed opening does not have to decode
    // a separate history block for every currently visible cube.
    const currentFiles = new Set([
      'current_state',
      'current_state.previous',
      'project_uuid',
      'project_settings',
      'history_marks',
      'project_information.json',
      'operation_index.json',
      'index_number',
      `transactions/${this.activeManifest.sequence}.json`
    ]);
    for (const pointer of Object.values(this.activeManifest.pointers))
      currentFiles.add(`${pointer.folder}/${pointer.local}.json`);
    for (const id of this.activeManifest.textureIds) currentFiles.add(`textures/${id}/current`);
    for (const record of referenceImageRecords(this.activeManifest.information)) {
      const reference =
        record.sourceRef ||
        (typeof record.source === 'string' ? crypto.createHash('sha256').update(record.source).digest('hex') : null);
      if (reference) currentFiles.add(`reference_images/${reference}.txt`);
    }
    files.sort((left, right) => Number(currentFiles.has(right[0])) - Number(currentFiles.has(left[0])));
    const archive = await packArchive(files);
    await atomicWrite(filePath, archive);
    if (markSaved)
      await writeJson(this.file('saved_state'), {
        sequence: this.activeManifest.sequence,
        filePath,
        projectUuid: this.projectUuid,
        fileHash: crypto.createHash('sha256').update(archive).digest('hex'),
        savedAt: new Date().toISOString()
      });
  }
  static inspectArchive(bytes, unpackedEntries = null) {
    const entries = unpackedEntries || unpackArchive(bytes);
    const state = JSON.parse(entries.get('current_state')?.toString('utf8') || 'null');
    if (state?.format !== FORMAT || !Number.isInteger(state.activeHead)) throw new Error('不是展開式 CubeBricks 項目');
    const storedUuid = JSON.parse(entries.get('project_uuid')?.toString('utf8') || 'null');
    const information = JSON.parse(entries.get('project_information.json')?.toString('utf8') || 'null');
    const projectUuid = validProjectUuid(storedUuid)
      ? storedUuid.toLowerCase()
      : validProjectUuid(information?.projectUuid)
        ? information.projectUuid.toLowerCase()
        : null;
    return {
      entries,
      projectUuid,
      activeHead: state.activeHead,
      signature(sequence) {
        const bytes = entries.get(`transactions/${sequence}.json`);
        return bytes ? historySignature(JSON.parse(bytes.toString('utf8'))) : null;
      },
      hasAncestor(sequence) {
        let current = state.activeHead;
        const visited = new Set();
        while (Number.isInteger(current) && !visited.has(current)) {
          if (current === sequence) return true;
          visited.add(current);
          const bytes = entries.get(`transactions/${current}.json`);
          current = bytes ? JSON.parse(bytes.toString('utf8')).parent : null;
        }
        return false;
      }
    };
  }
  static historySignature(manifest) {
    return historySignature(manifest);
  }
  static async readArchiveSnapshot(bytes) {
    const { entries, activeHead, projectUuid } = this.inspectArchive(bytes, openIndexedArchive(bytes));
    const readSource = (relative) => entries.get(relative)?.toString('utf8');
    const readRecord = (relative) => JSON.parse(readSource(relative) ?? 'null');
    const manifest = readRecord(`transactions/${activeHead}.json`);
    if (manifest?.format !== FORMAT || manifest.sequence !== activeHead || !manifest.information)
      throw new Error('項目快照損壞');
    return {
      ...(await hydrateSnapshotReferenceImages(manifest.information, readSource)),
      projectUuid,
      ...(await readSnapshotNodes(manifest, readRecord)),
      textures: await readSnapshotTextures(manifest, readRecord)
    };
  }
  static async fromArchive(
    bytes,
    directory,
    entries = null,
    onProgress = () => {},
    options = {},
    onHistoryProgress = () => {}
  ) {
    entries ||= options.deferHistory ? openIndexedArchive(bytes) : unpackArchive(bytes);
    if (!entries.has('current_state')) throw new Error('不是展開式 CubeBricks 項目');
    if (options.deferHistory && hasLargeHistory(entries, options)) {
      const journal = new ProjectJournal(directory);
      journal.onHistoryProgress = onHistoryProgress;
      journal.historyImport = await stageJournalImport(bytes, directory, entries, onProgress, onHistoryProgress);
      return journal.load();
    }
    const files = [...entries];
    for (const [name] of files)
      if (name.startsWith('/') || name.split('/').includes('..')) throw new Error('不安全的項目路徑');
    const directoriesByDepth = new Map();
    for (const [name] of files) {
      const parts = name.split('/');
      for (let depth = 1; depth < parts.length; depth++) {
        if (!directoriesByDepth.has(depth)) directoriesByDepth.set(depth, new Set());
        directoriesByDepth.get(depth).add(parts.slice(0, depth).join('/'));
      }
    }
    await fs.mkdir(directory, { recursive: true });
    // Create parents before concurrent file writes. In particular, Windows
    // may return EPERM when two recursive mkdir calls race on one ancestor.
    for (const depth of [...directoriesByDepth.keys()].sort((a, b) => a - b)) {
      await mapLimited(directoriesByDepth.get(depth), 16, async (relative) => {
        await fs.mkdir(path.join(directory, ...relative.split('/')), { recursive: true });
      });
    }
    let written = 0;
    let lastReported = 0;
    let lastReportTime = 0;
    const writeEntry = async ([name, value]) => {
      const filename = path.join(directory, ...name.split('/'));
      // This is a new, validated archive working directory. Each file is
      // immutable until current_state is durably written last, so a temporary
      // file and rename for every historical snapshot add no recovery value.
      const file = await fs.open(filename, 'wx');
      try {
        await file.writeFile(value);
        await file.sync();
      } finally {
        await file.close();
      }
      const progress = ++written / entries.size;
      const now = Date.now();
      if (progress === 1 || progress - lastReported >= 0.01 || now - lastReportTime >= 100) {
        lastReported = progress;
        lastReportTime = now;
        onProgress(progress, `正在建立工作檔案 ${written} / ${entries.size}`);
      }
    };
    // The committed state is the recovery marker. Keep it absent until every
    // snapshot and transaction is durable, even when independent files write
    // concurrently.
    await mapLimited(
      files.filter(([name]) => name !== 'current_state' && name !== 'current_state.previous'),
      16,
      writeEntry
    );
    if (entries.has('current_state.previous'))
      await writeEntry(['current_state.previous', entries.get('current_state.previous')]);
    await writeEntry(['current_state', entries.get('current_state')]);
    return new ProjectJournal(directory).load();
  }
}

module.exports = { ProjectJournal, atomicWrite, readJson, separate };
