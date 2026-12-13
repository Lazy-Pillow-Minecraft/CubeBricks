import { androidFiles, blobBase64 } from './files.js';

const magic = 'CBM2\r\n\x1a\n';
const decoder = new TextDecoder();
const encoder = new TextEncoder();
const maxIndex = 32 * 1024 * 1024;
const maxBlock = 128 * 1024 * 1024;

async function unpack(blob, limit) {
  const result = androidFiles.decompress(await blobBase64(blob), limit);
  if (result === null) throw new Error('CBMODEL 壓縮資料損壞或超出手機容量上限');
  return Uint8Array.from(atob(result), (byte) => byte.charCodeAt(0));
}

async function verify(bytes, expected) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const hex = Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join('');
  if (hex !== expected) throw new Error('CBMODEL 資料校驗失敗');
}

// Desktop archives store the active snapshot alongside history. Mobile only
// reads the blocks that contain the active nodes, textures and reference images.
export async function readAndroidCbmodel(file) {
  const header = await file.slice(0, 12).arrayBuffer();
  if (decoder.decode(header.slice(0, 8)) !== magic) return null;
  const length = header.byteLength === 12 ? new DataView(header).getUint32(8, true) : 0;
  if (!length || length > maxIndex || 12 + length > file.size) throw new Error('CBMODEL 索引損壞');
  const manifest = JSON.parse(decoder.decode(await unpack(file.slice(12, 12 + length), maxIndex)));
  if (
    manifest.format !== 'cubebricks-archive' ||
    manifest.version !== 2 ||
    ![manifest.blocks, manifest.blobs, manifest.files].every((items) => Array.isArray(items) && items.length <= 200000)
  )
    throw new Error('CBMODEL 索引版本不支援');
  let cursor = 12 + length;
  const index = (entry) => {
    if (!Number.isSafeInteger(entry.length) || entry.length < 0 || cursor + entry.length > file.size)
      throw new Error('CBMODEL 區塊索引損壞');
    const chunk = file.slice(cursor, cursor + entry.length);
    cursor += entry.length;
    return { ...entry, chunk };
  };
  const blocks = manifest.blocks.map(index);
  const blobs = new Map(manifest.blobs.map((entry) => [entry.hash, index(entry).chunk]));
  const entries = new Map(manifest.files.map((entry) => [entry.name, entry]));
  if (cursor !== file.size || entries.size !== manifest.files.length || blobs.size !== manifest.blobs.length)
    throw new Error('CBMODEL 索引大小不符');

  let currentBlock = -1;
  let plain;
  let snapshotSize = 0;
  async function read(name) {
    const entry = entries.get(name);
    const block = entry && blocks[entry.block];
    if (
      !block ||
      ![entry.offset, entry.length, entry.originalLength, block.size].every((n) => Number.isSafeInteger(n) && n >= 0) ||
      entry.offset + entry.length > block.size ||
      block.size > maxBlock ||
      (snapshotSize += entry.originalLength) > maxBlock
    )
      throw new Error(`CBMODEL 快照不完整或過大：${name}`);
    if (currentBlock !== entry.block) {
      plain = await unpack(block.chunk, block.size);
      if (plain.length !== block.size) throw new Error('CBMODEL 區塊大小不符');
      await verify(plain, block.hash);
      currentBlock = entry.block;
    }
    const stripped = plain.subarray(entry.offset, entry.offset + entry.length);
    const pieces = [];
    let offset = 0;
    let restoredLength = stripped.length;
    for (const image of entry.images || []) {
      const blob = blobs.get(image.hash);
      if (
        !blob ||
        !Number.isSafeInteger(image.at) ||
        image.at < offset ||
        image.at > stripped.length ||
        (image.prefix !== '' && !/^data:image\/[a-zA-Z0-9.+-]+;base64,$/.test(image.prefix))
      )
        throw new Error('CBMODEL 圖片索引損壞');
      restoredLength += image.prefix.length + 4 * Math.ceil(blob.size / 3);
      if (restoredLength > entry.originalLength) throw new Error('CBMODEL 圖片大小不符');
      pieces.push(stripped.subarray(offset, image.at), encoder.encode(image.prefix + (await blobBase64(blob))));
      offset = image.at;
    }
    pieces.push(stripped.subarray(offset));
    if (restoredLength !== entry.originalLength) throw new Error('CBMODEL 快照大小不符');
    const restored = pieces.length === 1 ? pieces[0] : await new Blob(pieces).arrayBuffer();
    await verify(restored, entry.hash);
    return decoder.decode(restored);
  }

  const json = async (name) => JSON.parse(await read(name));
  const { activeHead } = await json('current_state');
  const active = await json(`transactions/${activeHead}.json`);
  const { information, pointers } = active;
  const nodes = async (order) => {
    const result = [];
    for (const uid of order) {
      const pointer = pointers[uid];
      const record = pointer && (await json(`${pointer.folder}/${pointer.local}.json`));
      if (record?.deleted || record?.state?.uid !== uid) throw new Error(`CBMODEL 元素缺失：${uid}`);
      result.push(record.state);
    }
    return result;
  };
  for (const record of Object.values(information.referenceImages || {}).flat()) {
    if (!record?.sourceRef || record.source) continue;
    record.source = await read(`reference_images/${record.sourceRef}.txt`);
    delete record.sourceRef;
  }
  const textures = [];
  for (const id of active.textureIds) textures.push(await json(`textures/${id}/current`));
  return JSON.stringify({
    ...information,
    projectUuid: await json('project_uuid'),
    groups: await nodes(active.groupOrder),
    elements: await nodes(active.elementOrder),
    textures
  });
}
