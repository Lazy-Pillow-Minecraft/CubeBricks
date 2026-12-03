import fs from 'node:fs/promises';
import path from 'node:path';
import { UI_MESSAGES } from '../../src/common/i18n/messages.js';

// Rebuild authoring metadata from the existing, manually translated messages.
// This changes neither runtime labels nor language-pack contents.
const catalogFile = 'src/common/config/ui-text-catalog.json';
const previous = JSON.parse(await fs.readFile(catalogFile, 'utf8'));
const prior = new Map(previous.entries.map((entry) => [entry.zhHant, entry]));
const locations = new Map();
async function scan(directory) {
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    if (['src/assets', 'src/vendor', 'src/common/i18n'].includes(path.posix.join(directory, entry.name))) continue;
    const file = path.posix.join(directory, entry.name);
    if (entry.isDirectory()) {
      await scan(file);
      continue;
    }
    if (!/\.(?:js|html)$/.test(file)) continue;
    const source = await fs.readFile(file, 'utf8');
    for (const match of source.matchAll(/ui\.[a-z0-9]+(?:-[a-z0-9]+)*/g)) {
      const used = locations.get(match[0]) || new Set();
      used.add(`${file}:${source.slice(0, match.index).split('\n').length}`);
      locations.set(match[0], used);
    }
  }
}
await scan('src');
const entries = Object.entries(UI_MESSAGES)
  .map(([key, message]) => ({
    ...prior.get(message.zhHant),
    key,
    ...message,
    dynamic: /\$\{|\{\d+\}/.test(message.zhHant),
    englishMissing: /[\u3400-\u9fff]/.test(message.zhHant) && message.en === message.zhHant,
    locations: [...(locations.get(key) || [])].sort()
  }))
  .sort((a, b) => a.key.localeCompare(b.key));
await fs.writeFile(
  catalogFile,
  JSON.stringify({ generatedBy: 'node scripts/i18n/sync-catalog.mjs', entries }, null, 2) + '\n'
);
console.log(`Synchronized ${entries.length} existing translation IDs and their source locations.`);
