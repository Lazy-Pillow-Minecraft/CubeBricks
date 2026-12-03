// Import the official, pinned ESM build without adding a bundler or fetching
// code at application startup. Download first with npm pack (see vendor README).
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';

const integrity = 'GmATfUFAIoc90/KnkF/4nFI3rwjBWltgpyTD3Kh50Pabq89o3H++NIZa93Fat5bie1zFsiHcG9RbooDvofgc1Q==';
const archive = await readFile(process.argv[2] || 'build/bridge-editor-molang-2.0.2.tgz');
if (createHash('sha512').update(archive).digest('base64') !== integrity)
  throw Error('Unexpected Molang package checksum');
const tar = gunzipSync(archive),
  selected = new Map();
for (let offset = 0; offset + 512 <= tar.length; ) {
  const header = tar.subarray(offset, offset + 512);
  const name = header.subarray(0, 100).toString().split('\0')[0];
  if (!name) break;
  const size = parseInt(header.subarray(124, 136).toString().replace(/\0/g, '').trim(), 8);
  if (!Number.isSafeInteger(size) || size < 0 || offset + 512 + size > tar.length) throw Error('Invalid package entry');
  const destination = { 'package/dist/molang.es.js': 'molang.js', 'package/LICENSE': 'LICENSE' }[name];
  if (destination && [0, 48].includes(header[156]))
    selected.set(destination, tar.subarray(offset + 512, offset + 512 + size));
  offset += 512 + Math.ceil(size / 512) * 512;
}
if (selected.size !== 2) throw Error('Missing Molang distribution or license');
const directory = new URL('../src/vendor/molang', import.meta.url);
await mkdir(directory, { recursive: true });
for (const [name, bytes] of selected) await writeFile(new URL(name, directory), bytes);
console.log('Vendored @bridge-editor/molang 2.0.2 (official ESM and MIT license).');
