const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const path = require('path');
const { ProjectJournal } = require('../../../electron/journal/project-journal.cjs');
const {
  decodePng,
  encodePng,
  createTextureDelta,
  applyTextureDelta
} = require('../../../electron/journal/texture-delta.cjs');
const { packZip, unpackZip } = require('../../../electron/io/zip-store.cjs');
const {
  packArchive,
  unpackArchive,
  unpackArchiveWithProgress,
  isArchiveV2
} = require('../../../electron/journal/archive-codec.cjs');
const zlib = require('node:zlib');

test('retrying a committed request after a lost reply does not create another operation', async (t) => {
  const directory = await fs.mkdtemp(path.join(__dirname, '../../../.journal-request-retry-test-'));
  t.after(async () => fs.rm(directory, { recursive: true, force: true }));
  const journal = await new ProjectJournal(directory).initialize(model([]));
  const next = model([{ uid: 'cube_retry', type: 'cube', position: [1, 2, 3] }]);
  const first = await journal.commit(next, 'core.element.create', '建立 Cube', [], 'request-test-1');
  const repeated = await journal.commit(next, 'core.element.create', '建立 Cube', [], 'request-test-1');
  assert.equal(repeated.sequence, first.sequence);
  assert.equal((await journal.historyGraph()).nodes.length, 2);
  const reopened = await new ProjectJournal(directory).load();
  assert.equal(
    (await reopened.commit(next, 'core.element.create', '建立 Cube', [], 'request-test-1')).sequence,
    first.sequence
  );
  assert.equal((await reopened.historyGraph()).nodes.length, 2);
});

function image(color) {
  const rgba = Buffer.alloc(16 * 16 * 4);
  for (let pixel = 0; pixel < 16 * 16; pixel++) {
    rgba[pixel * 4] = color;
    rgba[pixel * 4 + 3] = 255;
  }
  return encodePng({ width: 16, height: 16, rgba });
}
function model(nodes, textures = []) {
  return JSON.stringify({
    name: 'test',
    formatVersion: 3,
    outliner: nodes.map((node) => node.uid),
    elements: nodes,
    groups: [],
    textures
  });
}
test('portable export embeds palette cards without changing the working journal', async () => {
  const directory = await fs.mkdtemp(path.join(__dirname, '../../../.journal-palette-export-test-'));
  const archivePath = `${directory}.cbmodel`;
  const snapshotPath = `${directory}-snapshot.cbmodel`;
  const importedDirectory = `${directory}-opened`;
  try {
    const journal = await new ProjectJournal(directory).initialize(model([]));
    const workingContent = await journal.content();
    const card = { id: 'palette-used', name: 'Used', colors: ['#123456'], scope: 'project' };
    const exportedContent = JSON.stringify({ ...JSON.parse(workingContent), palettes: [card] });
    await journal.archive(archivePath, { includeHistory: true, markSaved: false, currentContent: exportedContent });
    const entries = unpackArchive(await fs.readFile(archivePath));
    const manifest = JSON.parse(entries.get('transactions/1.json').toString('utf8'));
    const information = JSON.parse(entries.get('project_information.json').toString('utf8'));
    assert.deepEqual(manifest.information.palettes, [card]);
    assert.deepEqual(information.palettes, [card]);
    const opened = await ProjectJournal.fromArchive(await fs.readFile(archivePath), importedDirectory);
    assert.deepEqual(
      JSON.parse(await opened.content()).palettes,
      [card],
      'opening the exported model restores its embedded palette'
    );
    await journal.archive(snapshotPath, { includeHistory: false, markSaved: false, currentContent: exportedContent });
    const snapshot = await ProjectJournal.fromArchive(await fs.readFile(snapshotPath), `${directory}-snapshot-opened`);
    assert.deepEqual(
      JSON.parse(await snapshot.content()).palettes,
      [card],
      'current-state exports also restore their embedded palette'
    );
    assert.equal(
      JSON.parse(await journal.content()).palettes,
      undefined,
      'embedding must not become an undo step or change the active project'
    );
  } finally {
    await fs.rm(archivePath, { force: true });
    await fs.rm(snapshotPath, { force: true });
    await fs.rm(importedDirectory, { recursive: true, force: true });
    await fs.rm(`${directory}-snapshot-opened`, { recursive: true, force: true });
    await fs.rm(directory, { recursive: true, force: true });
  }
});
test('undo restores curve nodes and their local handles without mixing node identities', async () => {
  const directory = await fs.mkdtemp(path.join(__dirname, '../../../.journal-curve-node-test-'));
  try {
    const curve = {
      uid: 'curve_a',
      type: 'bezier3d',
      origin: [0, 0, 0],
      rotation: [0, 0, 0],
      nodes: [
        {
          uid: 'node_a',
          position: [0, 0, 0],
          rotation: [0, -90, -90],
          handleIn: [0, 0, -2],
          handleOut: [0, 0, 2],
          autoTangent: false
        },
        {
          uid: 'node_b',
          position: [0, 8, 0],
          rotation: [0, -90, -90],
          handleIn: [0, 0, -2],
          handleOut: [0, 0, 2],
          autoTangent: false
        }
      ]
    };
    const journal = await new ProjectJournal(directory).initialize(model([curve]));
    const edited = structuredClone(curve);
    edited.nodes.splice(1, 0, { ...structuredClone(curve.nodes[0]), uid: 'node_added', position: [2, 4, 0] });
    await journal.commit(model([edited]), 'core.curve.node_move');
    await journal.navigate('undo');
    assert.deepEqual(JSON.parse(await journal.content()).elements[0].nodes, curve.nodes);
    await journal.navigate('redo');
    assert.deepEqual(JSON.parse(await journal.content()).elements[0].nodes, edited.nodes);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});
test('texture delta stores both directions and restores pixels', () => {
  const before = image(25),
    after = image(210);
  const delta = createTextureDelta(before, after);
  assert.equal(delta.kind, 'tiles');
  assert.ok(delta.tiles[0].before && delta.tiles[0].after);
  assert.equal(applyTextureDelta(after, delta, 'before'), before);
  assert.equal(applyTextureDelta(before, delta, 'after'), after);
});

test('archive reader rejects unsafe Windows paths', () => {
  assert.throws(() => unpackZip(packZip([['C:/escape', Buffer.from('x')]])), /不安全路徑/);
  assert.throws(() => unpackZip(packZip([['texture:alt', Buffer.from('x')]])), /不安全路徑/);
});

test('legacy ZIP archive reports extraction progress', async () => {
  const original = [
    ['one', Buffer.from('first')],
    ['two', Buffer.from('second')]
  ];
  const progress = [];
  const restored = await unpackArchiveWithProgress(packZip(original), (value) => progress.push(value));
  for (const [name, value] of original) assert.deepEqual(restored.get(name), value);
  assert.equal(progress.at(-1), 1);
  assert.ok(progress.some((value) => value > 0 && value < 1));
});

test('CBM2 groups text, deduplicates images and restores exact file bytes', async () => {
  const source = image(48);
  const tile = zlib.deflateSync(Buffer.alloc(32 * 32 * 4, 3)).toString('base64');
  const entries = [
    ['transactions/1.json', Buffer.from(JSON.stringify({ image: source, value: 1 }, null, 2))],
    ['textures/example/current', Buffer.from(JSON.stringify({ source, value: 2 }, null, 2))],
    [
      'texture_changes/2/example.json',
      Buffer.from(
        JSON.stringify({
          image: {
            kind: 'tiles',
            tiles: [{ x: 0, y: 0, before: tile, after: tile }]
          }
        })
      )
    ],
    ['empty', Buffer.alloc(0)]
  ];
  const bytes = await packArchive(entries);
  assert.equal(isArchiveV2(bytes), true);
  const restored = unpackArchive(bytes);
  for (const [name, original] of entries) assert.deepEqual(restored.get(name), original);
  const progress = [];
  const streamed = await unpackArchiveWithProgress(bytes, (value, label) => progress.push({ value, label }));
  for (const [name, original] of entries) assert.deepEqual(streamed.get(name), original);
  assert.equal(progress.at(-1).value, 1);
  assert.ok(progress.some((step) => step.value > 0 && step.value < 1));
  const manifestLength = bytes.readUInt32LE(8);
  const manifest = JSON.parse(zlib.brotliDecompressSync(bytes.subarray(12, 12 + manifestLength)));
  assert.equal(manifest.blobs.length, 2);
  const damaged = Buffer.from(bytes);
  damaged[damaged.length - 1] ^= 1;
  assert.throws(() => unpackArchive(damaged), /校驗失敗/);
});

test('history cap retains a sound undo baseline while snapshot export leaves the working history intact', async () => {
  const root = await fs.mkdtemp(path.join(__dirname, '../../../.journal-cap-test-'));
  try {
    const directory = path.join(root, 'working');
    const cube = { uid: 'cube_a', type: 'cube', position: [0, 0, 0] };
    const texture = { uuid: 'texture_a', source: image(0) };
    const journal = await new ProjectJournal(directory).initialize(model([cube], [texture]));
    for (let value = 1; value <= 4; value++) {
      await journal.commit(
        model([{ ...cube, position: [value, 0, 0] }], [{ ...texture, source: image(value * 40) }]),
        'core.element.move'
      );
    }
    const currentContent = JSON.parse(await journal.content());
    const fullPath = path.join(root, 'full.cbmodel');
    const snapshotPath = path.join(root, 'snapshot.cbmodel');
    const result = await journal.compactHistory(2);
    assert.deepEqual([result.retained, result.baseline], [3, 3]);
    assert.equal((await journal.manifest(3)).parent, null);
    assert.equal((await journal.navigate('undo')).sequence, 4);
    assert.equal((await journal.navigate('undo')).sequence, 3);
    assert.equal(await journal.navigate('undo'), null);
    assert.equal(JSON.parse(await journal.content()).textures[0].source, image(80));
    await journal.navigate('redo');
    await journal.navigate('redo');
    assert.deepEqual(JSON.parse(await journal.content()), currentContent);
    await journal.archive(fullPath);
    await journal.archive(snapshotPath, { includeHistory: false, markSaved: false });
    const full = await ProjectJournal.fromArchive(await fs.readFile(fullPath), path.join(root, 'full'));
    const snapshot = await ProjectJournal.fromArchive(await fs.readFile(snapshotPath), path.join(root, 'snapshot'));
    assert.deepEqual(JSON.parse(await snapshot.content()), currentContent);
    assert.deepEqual(JSON.parse(await full.content()), currentContent);
    assert.equal(snapshot.state.activeHead, 1);
    assert.equal(journal.state.activeHead, 5);
    assert.equal((await full.navigate('undo')).sequence, 4);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('legacy archive receives one persistent project UUID on first expansion', async () => {
  const root = await fs.mkdtemp(path.join(__dirname, '../../../.journal-legacy-uuid-test-'));
  try {
    const original = await new ProjectJournal(path.join(root, 'source')).initialize(model([]));
    const archivePath = path.join(root, 'legacy.cbmodel');
    await original.archive(archivePath);
    const entries = unpackArchive(await fs.readFile(archivePath));
    entries.delete('project_uuid');
    for (const name of ['project_information.json', 'transactions/1.json']) {
      const record = JSON.parse(entries.get(name).toString());
      delete (name === 'project_information.json' ? record : record.information).projectUuid;
      entries.set(name, Buffer.from(JSON.stringify(record)));
    }
    const legacy = packZip([...entries]);
    assert.equal(ProjectJournal.inspectArchive(legacy).projectUuid, null);
    const expanded = await ProjectJournal.fromArchive(legacy, path.join(root, 'expanded'));
    const uuid = JSON.parse(await expanded.content()).projectUuid;
    assert.match(uuid, /^[0-9a-f-]{36}$/);
    await expanded.archive(archivePath);
    assert.equal(ProjectJournal.inspectArchive(await fs.readFile(archivePath)).projectUuid, uuid);
    assert.equal((await new ProjectJournal(path.join(root, 'expanded')).load()).projectUuid, uuid);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('texture delta stores only changed tiles, not a full image per operation', () => {
  const beforePixels = Buffer.alloc(64 * 64 * 4);
  const afterPixels = Buffer.from(beforePixels);
  afterPixels[(41 * 64 + 47) * 4] = 180;
  afterPixels[(41 * 64 + 47) * 4 + 3] = 255;
  const before = encodePng({ width: 64, height: 64, rgba: beforePixels });
  const after = encodePng({ width: 64, height: 64, rgba: afterPixels });
  const delta = createTextureDelta(before, after);
  assert.equal(delta.kind, 'tiles');
  assert.equal(delta.tiles.length, 1);
  assert.deepEqual([delta.tiles[0].x, delta.tiles[0].y], [32, 32]);
  assert.equal(applyTextureDelta(before, delta, 'after'), after);
  assert.equal(applyTextureDelta(after, delta, 'before'), before);
});

test('reference images are stored once and indexed by every journal state', async () => {
  const root = await fs.mkdtemp(path.join(__dirname, '../../../.journal-reference-test-'));
  try {
    const source = image(73);
    const cube = { uid: 'cube_a', type: 'cube', position: [0, 0, 0] };
    const referenceImages = {
      general: [{ uid: 'ref_a', source, offset: [0, 0], scale: 1 }],
      x: [{ uid: 'ref_b', source, offset: [0, 0], scale: 1 }],
      y: [],
      z: []
    };
    const content = (position, offset) =>
      JSON.stringify({
        ...JSON.parse(model([{ ...cube, position: [position, 0, 0] }])),
        referenceImages: {
          ...referenceImages,
          general: [{ ...referenceImages.general[0], offset: [offset, 0] }]
        }
      });
    const working = path.join(root, 'working');
    const journal = await new ProjectJournal(working).initialize(content(0, 0));
    await journal.commit(content(2, 7), 'core.element.move', '移動元素');
    const first = await journal.manifest(1);
    const second = await journal.manifest(2);
    assert.equal(first.information.referenceImages.general[0].source, undefined);
    assert.equal(second.information.referenceImages.general[0].source, undefined);
    assert.equal(
      first.information.referenceImages.general[0].sourceRef,
      first.information.referenceImages.x[0].sourceRef
    );
    assert.equal(
      second.information.referenceImages.general[0].sourceRef,
      first.information.referenceImages.general[0].sourceRef
    );
    assert.equal((await fs.readdir(path.join(working, 'reference_images'))).length, 1);
    assert.equal(JSON.parse(await journal.content()).referenceImages.general[0].source, source);
    await journal.checkout(1);
    assert.equal(JSON.parse(await journal.content()).referenceImages.x[0].source, source);
    const archive = path.join(root, 'references.cbmodel');
    await journal.archive(archive);
    const reopened = await ProjectJournal.fromArchive(await fs.readFile(archive), path.join(root, 'reopened'));
    assert.equal(JSON.parse(await reopened.content()).referenceImages.general[0].source, source);

    // Existing journals that inlined the image in each manifest remain readable.
    const legacy = await reopened.manifest(1);
    for (const record of [legacy.information.referenceImages.general[0], legacy.information.referenceImages.x[0]]) {
      record.source = source;
      delete record.sourceRef;
    }
    await fs.writeFile(path.join(root, 'reopened', 'transactions', '1.json'), JSON.stringify(legacy));
    await fs.rm(path.join(root, 'reopened', 'reference_images'), { recursive: true });
    const legacyJournal = await new ProjectJournal(path.join(root, 'reopened')).load();
    const compactedArchive = path.join(root, 'legacy-compacted.cbmodel');
    await legacyJournal.archive(compactedArchive);
    const archivedEntries = unpackArchive(await fs.readFile(compactedArchive));
    assert.equal([...archivedEntries.keys()].filter((name) => name.startsWith('reference_images/')).length, 1);
    assert.equal(
      JSON.parse(archivedEntries.get('transactions/1.json').toString()).information.referenceImages.general[0].source,
      undefined,
      'saving an older journal compacts its inline reference image history'
    );
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('multi-element operation, branch preservation, archive and recovery', async () => {
  const root = await fs.mkdtemp(path.join(__dirname, '../../../.journal-test-'));
  try {
    const directory = path.join(root, 'working');
    const a = { uid: 'cube_a', type: 'cube', position: [0, 0, 0] };
    const b = { uid: 'cube_b', type: 'cube', position: [0, 0, 0] };
    const texture = { uuid: 'texture_a', name: 'texture.png', source: image(10) };
    const journal = await new ProjectJournal(directory).initialize(model([a, b], [texture]));
    const result = await journal.commit(
      model(
        [
          { ...a, position: [2, 0, 0] },
          { ...b, position: [3, 0, 0] }
        ],
        [{ ...texture, source: image(70) }]
      ),
      'core.element.move',
      '移動元素'
    );
    assert.equal(result.globalSequence, '2_T');
    const aRecord = JSON.parse(await fs.readFile(path.join(directory, 'elements/geometric/cubes/cube_a/2.json')));
    const bRecord = JSON.parse(await fs.readFile(path.join(directory, 'elements/geometric/cubes/cube_b/2.json')));
    assert.equal(aRecord.globalSequence, bRecord.globalSequence);
    assert.equal(aRecord.operationId, 'core.element.move');
    await journal.checkout(1);
    assert.equal(JSON.parse(await journal.content()).textures[0].source, texture.source);
    const branch = await journal.commit(
      model([{ ...a, position: [9, 0, 0] }, b], [texture]),
      'core.element.move',
      '移動元素'
    );
    assert.equal(branch.sequence, 3);
    assert.equal(
      JSON.parse(await fs.readFile(path.join(directory, 'elements/geometric/cubes/cube_a/3.json'))).state.position[0],
      9
    );
    assert.equal((await journal.manifest(2)).parent, 1);
    assert.equal((await journal.manifest(3)).parent, 1);
    const archive = path.join(root, 'model.cbmodel');
    await journal.archive(archive);
    const reopened = await ProjectJournal.fromArchive(await fs.readFile(archive), path.join(root, 'reopened'));
    assert.equal(JSON.parse(await reopened.content()).elements[0].position[0], 9);
    await reopened.checkout(2);
    assert.equal(JSON.parse(await reopened.content()).textures[0].source, image(70));
    const deleted = await reopened.commit(
      model(
        [
          { ...a, position: [2, 0, 0] },
          { ...b, position: [3, 0, 0] }
        ],
        []
      ),
      'core.texture.delete',
      '刪除貼圖'
    );
    assert.equal(JSON.parse(await reopened.content()).textures.length, 0);
    await reopened.checkout(2);
    assert.equal(JSON.parse(await reopened.content()).textures[0].source, image(70));
    await reopened.checkout(deleted.sequence);
    assert.equal(JSON.parse(await reopened.content()).textures.length, 0);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('pending global state rolls back incomplete transaction', async () => {
  const root = await fs.mkdtemp(path.join(__dirname, '../../../.journal-crash-test-'));
  try {
    const journal = await new ProjectJournal(root).initialize(
      model([{ uid: 'cube_a', type: 'cube', position: [0, 0, 0] }])
    );
    await fs.writeFile(path.join(root, 'index_number'), '2');
    await fs.writeFile(
      path.join(root, 'current_state'),
      JSON.stringify({ ...journal.state, status: 'in_progress', sequence: 2 })
    );
    const reopened = await new ProjectJournal(root).load();
    assert.equal(reopened.state.activeHead, 1);
    assert.equal(JSON.parse(await reopened.content()).elements[0].position[0], 0);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('locator files update only for changed nodes and recover after an interrupted sync', async () => {
  const root = await fs.mkdtemp(path.join(__dirname, '../../../.journal-pointer-test-'));
  try {
    const a = { uid: 'cube_a', type: 'cube', position: [0, 0, 0] };
    const b = { uid: 'cube_b', type: 'cube', position: [0, 0, 0] };
    const journal = await new ProjectJournal(root).initialize(model([a, b]));
    const aLocator = path.join(root, 'elements/geometric/cubes/cube_a/locator');
    const bLocator = path.join(root, 'elements/geometric/cubes/cube_b/locator');
    const untouched = await fs.readFile(bLocator, 'utf8');
    await journal.commit(model([{ ...a, position: [4, 0, 0] }, b]), 'core.element.move', '移動元素');
    assert.equal(await fs.readFile(bLocator, 'utf8'), untouched);
    const expected = await fs.readFile(aLocator, 'utf8');
    await fs.writeFile(aLocator, JSON.stringify({ identifier: 'cube_a', local: 1 }));
    await fs.writeFile(path.join(root, 'current_state'), JSON.stringify({ ...journal.state, pointerSyncFrom: 1 }));
    const reopened = await new ProjectJournal(root).load();
    assert.equal(await fs.readFile(aLocator, 'utf8'), expected);
    assert.equal(await fs.readFile(bLocator, 'utf8'), untouched);
    assert.equal(reopened.state.pointerSyncFrom, undefined);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

async function withJournal(run) {
  const root = await fs.mkdtemp(path.join(__dirname, '../../../.journal-regression-'));
  try {
    await run(root);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

test('missing old root does not block intact adjacent undo and redo', () =>
  withJournal(async (root) => {
    const cube = { uid: 'cube_a', type: 'cube', position: [0, 0, 0] };
    const journal = await new ProjectJournal(root).initialize(model([cube]));
    await journal.commit(model([{ ...cube, position: [1, 0, 0] }]), 'core.element.move');
    await journal.commit(model([{ ...cube, position: [2, 0, 0] }]), 'core.element.move');
    await fs.unlink(path.join(root, 'transactions/1.json'));
    assert.equal(JSON.parse((await journal.navigate('undo')).content).elements[0].position[0], 1);
    assert.equal(JSON.parse((await journal.navigate('redo')).content).elements[0].position[0], 2);
    await journal.navigate('undo');
    await assert.rejects(journal.navigate('undo'), /操作 1 的記錄缺失/);
    assert.equal(journal.state.activeHead, 2);
    assert.equal(JSON.parse(await journal.content()).elements[0].position[0], 1);
  }));

test('deleted working directory cannot be silently recreated by a stale writer', () =>
  withJournal(async (root) => {
    const working = path.join(root, 'working');
    const cube = { uid: 'cube_a', type: 'cube', position: [0, 0, 0] };
    const journal = await new ProjectJournal(working).initialize(model([cube]));
    await fs.rename(working, path.join(root, 'preserved'));
    await assert.rejects(journal.commit(model([{ ...cube, position: [4, 0, 0] }]), 'core.element.move'), /移除/);
    await assert.rejects(fs.access(working), { code: 'ENOENT' });
  }));

test('damaged target snapshot fails before changing committed head or textures', () =>
  withJournal(async (root) => {
    const cube = { uid: 'cube_a', type: 'cube', position: [0, 0, 0] };
    const journal = await new ProjectJournal(root).initialize(model([cube]));
    await journal.commit(model([{ ...cube, position: [4, 0, 0] }]), 'core.element.move');
    const record = path.join(root, 'elements/geometric/cubes/cube_a/1.json');
    const corrupted = JSON.parse(await fs.readFile(record));
    corrupted.state.position[0] = 999;
    await fs.writeFile(record, JSON.stringify(corrupted));
    await assert.rejects(journal.checkout(1), /快照損壞/);
    assert.equal(JSON.parse(await fs.readFile(path.join(root, 'current_state'))).activeHead, 2);
    assert.equal(JSON.parse(await journal.content()).elements[0].position[0], 4);
  }));

test('missing pointer cannot silently drop an element during restoration', () =>
  withJournal(async (root) => {
    const cube = { uid: 'cube_a', type: 'cube', position: [0, 0, 0] };
    const journal = await new ProjectJournal(root).initialize(model([cube]));
    delete journal.activeManifest.pointers.cube_a;
    await assert.rejects(journal.content(), /元素索引損壞/);
  }));

test('failed post-commit finalization is recovered before another write in the same process', () =>
  withJournal(async (root) => {
    const cube = { uid: 'cube_a', type: 'cube', position: [0, 0, 0] };
    const texture = { uuid: 'texture_a', source: image(10) };
    const journal = await new ProjectJournal(root).initialize(model([cube], [texture]));
    const writePointers = journal.writeNodePointers;
    journal.writeNodePointers = async () => {
      throw new Error('injected finalization failure');
    };
    const updated = model([{ ...cube, position: [6, 0, 0] }], [{ ...texture, source: image(80) }]);
    await assert.rejects(journal.commit(updated, 'core.element.move'), /injected/);
    journal.writeNodePointers = writePointers;
    assert.equal((await journal.commit(updated, 'core.element.move')).changed, false);
    assert.equal(journal.state.pointerSyncFrom, undefined);
    const undo = JSON.parse((await journal.navigate('undo')).content);
    assert.equal(undo.elements[0].position[0], 0);
    assert.equal(undo.textures[0].source, texture.source);
  }));

test('committed texture staging finishes after crash, incomplete staging rolls back', () =>
  withJournal(async (root) => {
    const texture = { uuid: 'texture_a', source: image(10) };
    const journal = await new ProjectJournal(root).initialize(model([], [texture]));
    await journal.commit(model([], [{ ...texture, source: image(80) }]), 'core.paint.stroke');
    await fs.writeFile(path.join(root, 'textures/texture_a/current'), JSON.stringify(texture));
    await fs.writeFile(
      path.join(root, 'textures/texture_a/next'),
      JSON.stringify({ sequence: 2, purpose: 'commit', texture: { ...texture, source: image(80) } })
    );
    const restored = await new ProjectJournal(root).load();
    assert.equal(JSON.parse(await restored.content()).textures[0].source, image(80));
    await fs.writeFile(
      path.join(root, 'current_state'),
      JSON.stringify({ ...restored.state, status: 'checking_out', targetHead: 1 })
    );
    await fs.writeFile(
      path.join(root, 'textures/texture_a/next'),
      JSON.stringify({ sequence: 1, purpose: 'checkout', texture })
    );
    const rolledBack = await new ProjectJournal(root).load();
    assert.equal(rolledBack.state.activeHead, 2);
    assert.equal(JSON.parse(await rolledBack.content()).textures[0].source, image(80));
    assert.equal(rolledBack.state.targetHead, undefined);
  }));

test('bulk texture assignment undoes all faces, UV flags, hierarchy and texture folders together', () =>
  withJournal(async (root) => {
    const nodes = ['a', 'b'].map((id) => ({
      uid: `cube_${id}`,
      type: 'cube',
      autoUv: true,
      position: [0, 0, 0],
      faces: { north: { texture: 'old_texture', uv: [2, 3, 6, 9] } }
    }));
    const before = JSON.parse(model(nodes));
    before.groups = [
      {
        uid: 'group_a',
        type: 'group',
        children: nodes.map((node) => node.uid),
        pivot: [1, 2, 3],
        rotation: [12, 17, 26]
      }
    ];
    before.outliner = ['group_a'];
    before.textureGroups = [{ uid: 'folder_a', name: 'folder' }];
    const journal = await new ProjectJournal(root).initialize(before);
    before.projectUuid = journal.projectUuid;
    const after = structuredClone(before);
    after.elements.forEach((cube) => {
      cube.faces.north.texture = 'new_texture';
      cube.autoUv = false;
    });
    const result = await journal.commit(after, 'core.texture.assign');
    assert.equal(result.globalSequence, '2_T');
    assert.deepEqual(JSON.parse((await journal.navigate('undo')).content), before);
    assert.deepEqual(JSON.parse((await journal.navigate('redo')).content), after);
  }));

test('paint and model edits undo and redo in one chronological history', () =>
  withJournal(async (root) => {
    const cube = { uid: 'cube_a', type: 'cube', position: [0, 0, 0] };
    const texture = { uuid: 'texture_a', source: image(10) };
    const journal = await new ProjectJournal(root).initialize(model([cube], [texture]));
    await journal.commit(model([cube], [{ ...texture, source: image(80) }]), 'core.paint.stroke');
    await journal.commit(
      model([{ ...cube, position: [5, 0, 0] }], [{ ...texture, source: image(80) }]),
      'core.element.move'
    );
    const modelUndo = await journal.navigate('undo');
    assert.equal(modelUndo.textureChanged, false);
    let restored = JSON.parse(modelUndo.content);
    assert.equal(restored.elements[0].position[0], 0);
    assert.equal(restored.textures[0].source, image(80));
    const paintUndo = await journal.navigate('undo');
    assert.equal(paintUndo.textureChanged, true);
    restored = JSON.parse(paintUndo.content);
    assert.equal(restored.elements[0].position[0], 0);
    assert.equal(restored.textures[0].source, image(10));
    restored = JSON.parse((await journal.navigate('redo')).content);
    assert.equal(restored.textures[0].source, image(80));
    restored = JSON.parse((await journal.navigate('redo')).content);
    assert.equal(restored.elements[0].position[0], 5);
  }));

test('batched cube restoration retains outliner order and validates every snapshot', () =>
  withJournal(async (root) => {
    const cubes = Array.from({ length: 145 }, (_, index) => ({
      uid: `cube_${index}`,
      type: 'cube',
      position: [index, 0, 0]
    }));
    const journal = await new ProjectJournal(root).initialize(model(cubes));
    await journal.commit(
      model(cubes.map((cube, index) => (index === 80 ? { ...cube, position: [999, 0, 0] } : cube))),
      'core.element.move'
    );
    const restored = JSON.parse((await journal.navigate('undo')).content);
    assert.deepEqual(
      restored.elements.map((cube) => cube.uid),
      cubes.map((cube) => cube.uid)
    );
    assert.equal(restored.elements[80].position[0], 80);
  }));

test('first undo after reopening reads only changed Cube snapshots', () =>
  withJournal(async (root) => {
    const cubes = Array.from({ length: 80 }, (_, index) => ({
      uid: `cube_${index}`,
      type: 'cube',
      position: [index, 0, 0]
    }));
    const journal = await new ProjectJournal(root).initialize(model(cubes));
    await journal.commit(
      model(cubes.map((cube, index) => (index === 40 ? { ...cube, position: [999, 0, 0] } : cube))),
      'core.element.move'
    );
    const reopened = await new ProjectJournal(root).load();
    reopened.readNodes = () => {
      throw new Error('unexpected full node scan');
    };
    const restored = JSON.parse((await reopened.navigate('undo')).content);
    assert.equal(restored.elements[40].position[0], 40);
    assert.equal(restored.elements.length, 80);
  }));

test('duplicate node IDs are rejected rather than overwriting a different snapshot', () =>
  withJournal(async (root) => {
    const node = { uid: 'cube_a', type: 'cube' };
    await assert.rejects(new ProjectJournal(root).initialize(model([node, node])), /重複/);
  }));

function withPngComment(source) {
  const chunk = Buffer.alloc(16);
  chunk.writeUInt32BE(4, 0);
  chunk.write('tEXt', 4);
  chunk.write('test', 8);
  let crc = 0xffffffff;
  for (const byte of chunk.subarray(4, 12)) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  }
  chunk.writeUInt32BE((crc ^ 0xffffffff) >>> 0, 12);
  const png = Buffer.from(source.slice(22), 'base64');
  return `data:image/png;base64,${Buffer.concat([png.subarray(0, -12), chunk, png.subarray(-12)]).toString('base64')}`;
}

test('reencoded PNG after undo does not create a false edit or destroy redo', () =>
  withJournal(async (root) => {
    const texture = { uuid: 'texture_a', source: withPngComment(image(10)), layers: null };
    const journal = await new ProjectJournal(root).initialize(model([], [texture]));
    await journal.commit(model([], [{ ...texture, source: image(80) }]), 'core.paint.stroke');
    const undone = await journal.navigate('undo');
    // Cached checkout can preserve the original encoding. Explicitly re-encode
    // as a canvas save would, rather than requiring checkout to change bytes.
    const reencoded = JSON.parse(undone.content);
    reencoded.textures[0].source = encodePng(decodePng(reencoded.textures[0].source));
    assert.notEqual(reencoded.textures[0].source, texture.source);
    assert.equal((await journal.commit(JSON.stringify(reencoded), 'core.element.property')).changed, false);
    assert.equal((await journal.navigate('redo')).sequence, 2);
  }));

test('undo preserves source-less layer groups and empty image sources', () =>
  withJournal(async (root) => {
    const texture = {
      uuid: 'texture_a',
      source: image(10),
      layers: [
        { uid: 'group_a', type: 'group', name: 'group' },
        { uid: 'layer_a', parentUid: 'group_a', source: '' }
      ]
    };
    const cube = { uid: 'cube_a', type: 'cube', position: [0, 0, 0] };
    const journal = await new ProjectJournal(root).initialize(model([cube], [texture]));
    await journal.commit(
      model(
        [{ ...cube, position: [1, 0, 0] }],
        [
          {
            ...texture,
            layers: [texture.layers[0], { ...texture.layers[1], source: image(70) }]
          }
        ]
      ),
      'core.paint.stroke'
    );
    const undone = JSON.parse((await journal.navigate('undo')).content);
    assert.deepEqual(undone.textures[0], texture);
    const redone = JSON.parse((await journal.navigate('redo')).content);
    assert.equal(redone.textures[0].layers[1].source, image(70));
  }));

test('undo keeps a texture without a top-level image source absent', () =>
  withJournal(async (root) => {
    const texture = { uuid: 'texture_a', layers: [{ uid: 'group_a', type: 'group' }] };
    const journal = await new ProjectJournal(root).initialize(model([], [texture]));
    await journal.commit(model([], [{ ...texture, name: 'renamed' }]), 'core.texture.property');
    assert.deepEqual(JSON.parse((await journal.navigate('undo')).content).textures[0], texture);
  }));

test('older layer deltas do not invent a source for group layers', () =>
  withJournal(async (root) => {
    const texture = {
      uuid: 'texture_a',
      source: image(10),
      layers: [
        { uid: 'group_a', type: 'group', name: 'group' },
        { uid: 'layer_a', parentUid: 'group_a', source: image(10) }
      ]
    };
    const journal = await new ProjectJournal(root).initialize(model([], [texture]));
    await journal.commit(
      model(
        [],
        [
          {
            ...texture,
            layers: [{ ...texture.layers[0], name: 'renamed' }, texture.layers[1]]
          }
        ]
      ),
      'core.texture.property'
    );
    const filename = path.join(root, 'texture_changes', '2', 'texture_a.json');
    const older = JSON.parse(await fs.readFile(filename, 'utf8'));
    delete older.layerSourcePresence;
    delete older.imageSourcePresence;
    await fs.writeFile(filename, JSON.stringify(older));
    assert.deepEqual(JSON.parse((await journal.navigate('undo')).content).textures[0], texture);
  }));

test('legacy texture hashes compare actual pixels instead of creating false history', () =>
  withJournal(async (root) => {
    const texture = { uuid: 'texture_a', source: withPngComment(image(10)), layers: null };
    const journal = await new ProjectJournal(root).initialize(model([], [texture]));
    delete journal.activeManifest.textureHashVersion;
    journal.activeManifest.textureHashes.texture_a = 'legacy-encoding-hash';
    await fs.writeFile(path.join(root, 'transactions/1.json'), JSON.stringify(journal.activeManifest));
    assert.equal(
      (await journal.commit(model([], [{ ...texture, source: image(10) }]), 'core.element.property')).changed,
      false
    );
  }));

test('redo returns to the branch actually undone, including after reopen', () =>
  withJournal(async (root) => {
    const cube = { uid: 'cube_a', type: 'cube', position: [0, 0, 0] };
    const journal = await new ProjectJournal(root).initialize(model([cube]));
    await journal.commit(model([{ ...cube, position: [2, 0, 0] }]), 'core.element.move');
    await journal.checkout(1);
    await journal.commit(model([{ ...cube, position: [3, 0, 0] }]), 'core.element.move');
    await journal.checkout(2);
    await journal.navigate('undo');
    const reopened = await new ProjectJournal(root).load();
    const result = await reopened.navigate('redo');
    assert.equal(result.sequence, 2);
    assert.equal(JSON.parse(result.content).elements[0].position[0], 2);
  }));
