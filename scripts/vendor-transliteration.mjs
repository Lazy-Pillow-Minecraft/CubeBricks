// Copy only the official offline browser build and license from a pinned archive.
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';

const integrity = 'rCVoWvYXlRMKdwymthS6IR25z2XQnV3Iad3mQPpC+CEdvF7Q8yhq4a3HRPCIDf42nij2v5w7lItxn6cwqcSKiw==';
const archive = await readFile(process.argv[2] || 'build/transliteration-2.7.0.tgz');
if (createHash('sha512').update(archive).digest('base64') !== integrity)
  throw Error('Unexpected transliteration package checksum');
const tar = gunzipSync(archive),
  selected = new Map();
for (let offset = 0; offset + 512 <= tar.length; ) {
  const header = tar.subarray(offset, offset + 512);
  const name = header.subarray(0, 100).toString().split('\0')[0];
  if (!name) break;
  const size = parseInt(header.subarray(124, 136).toString().replace(/\0/g, '').trim(), 8);
  if (!Number.isSafeInteger(size) || size < 0 || offset + 512 + size > tar.length) throw Error('Invalid package entry');
  const destination = {
    'package/dist/browser/bundle.esm.min.js': 'transliteration.js',
    'package/LICENSE.txt': 'LICENSE'
  }[name];
  if (destination && [0, 48].includes(header[156]))
    selected.set(destination, tar.subarray(offset + 512, offset + 512 + size));
  offset += 512 + Math.ceil(size / 512) * 512;
}
if (selected.size !== 2) throw Error('Missing transliteration distribution or license');
const directory = new URL('../src/vendor/transliteration', import.meta.url);
await mkdir(directory, { recursive: true });
for (const [name, bytes] of selected) await writeFile(new URL(name, directory), bytes);
console.log('Vendored transliteration 2.7.0 (official browser ESM and MIT license).');
