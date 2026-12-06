import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

// Read the installed BB 5.2.4 interpreter/axis conversion for compatibility
// tests only. No BB implementation is vendored or shipped with CubeBricks.
export function installedBlockbenchRuntime() {
  const archive =
    process.env.CUBEBRICKS_BLOCKBENCH_ASAR ||
    path.join(os.homedir(), 'AppData/Local/Programs/Blockbench/resources/app.asar');
  if (!fs.existsSync(archive)) return null;
  const { extractFile } = createRequire(import.meta.url)('@electron/asar');
  const bundle = extractFile(archive, 'dist/bundle.js').toString();
  const alias = /MolangParser:new ([\w$]+)/.exec(bundle)?.[1];
  const constructor = new RegExp(`var ${alias?.replace(/\$/g, '\\$')}=([\\w$]+);`).exec(bundle)?.[1];
  const start = bundle.indexOf(`function ${constructor}(`),
    end = bundle.indexOf(`var ${alias}=${constructor};`, start);
  assert.ok(start >= 0 && end > start, 'locate the installed BB Molang implementation');
  const utilities =
    bundle.slice(bundle.lastIndexOf('var P2=', start), bundle.indexOf(',cn=', bundle.lastIndexOf('vs=', start))) + ';';
  const Parser = new Function(utilities + bundle.slice(start, end) + `;return ${constructor};`)();
  const parser = new Parser();
  const returnAt = bundle.indexOf('function s1('),
    inverseAt = bundle.indexOf('function Aae(');
  assert.ok(returnAt >= 0 && inverseAt > returnAt, 'locate BB 5.2.4 axis conversion');
  const invert = new Function(bundle.slice(bundle.lastIndexOf('var Sae=', returnAt), inverseAt) + ';return gl;')();
  const upgraded = new WeakMap();
  return {
    invert,
    keys(keys) {
      if (!upgraded.has(keys)) {
        const copy = structuredClone(keys);
        for (const key of copy)
          for (const point of key.data_points) {
            if (key.channel !== 'scale') point.x = invert(point.x);
            if (key.channel === 'rotation') point.y = invert(point.y);
          }
        upgraded.set(keys, copy);
      }
      return upgraded.get(keys);
    },
    evaluate(value, time) {
      return parser.parse(value, { 'query.anim_time': time });
    }
  };
}
