import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { parsers } from 'prettier/plugins/acorn';

// Validate paths independently of execution: a broken Worker or stylesheet
// may not be exercised by a unit test importing its parent module.
async function filesIn(directory) {
  const result = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    // Only bundled root assets are generated. texture/assets contains source.
    if (directory === 'src' && ['vendor', 'assets'].includes(entry.name)) continue;
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) result.push(...(await filesIn(file)));
    else if (/\.(?:js|mjs|cjs|css|html)$/.test(entry.name)) result.push(file);
  }
  return result;
}
function walk(node, visit) {
  if (!node || typeof node !== 'object') return;
  if (node.type) visit(node);
  for (const [key, value] of Object.entries(node)) {
    if (['loc', 'range', 'comments', 'tokens'].includes(key)) continue;
    if (Array.isArray(value)) value.forEach((child) => walk(child, visit));
    else if (value && typeof value === 'object') walk(value, visit);
  }
}
const files = (await Promise.all(['src', 'electron', 'scripts'].map(filesIn))).flat();
let references = 0;
const errors = [];
for (const file of files) {
  const source = await readFile(file, 'utf8');
  const paths = new Map();
  const literalPath = (node, browser = false) => {
    if (node?.type === 'Literal' && typeof node.value === 'string' && node.value.startsWith('.'))
      paths.set(node.value, browser);
  };
  if (/\.(js|mjs|cjs)$/.test(file)) {
    const ast = await parsers.acorn.parse(source);
    walk(ast, (node) => {
      if (['ImportDeclaration', 'ExportNamedDeclaration', 'ExportAllDeclaration'].includes(node.type))
        literalPath(node.source);
      // Electron tests serialize these functions and run them in src/index.html.
      if (node.type === 'ImportExpression') literalPath(node.source, /browser|action-icons/.test(file));
      if (
        node.type === 'CallExpression' &&
        (node.callee.name === 'require' ||
          (node.callee.object?.name === 'require' && node.callee.property?.name === 'resolve') ||
          (node.callee.type === 'CallExpression' && node.callee.callee.name === 'createRequire'))
      )
        literalPath(node.arguments[0]);
      if (
        node.type === 'NewExpression' &&
        node.callee.name === 'URL' &&
        source.slice(node.arguments[1]?.start, node.arguments[1]?.end) === 'import.meta.url'
      )
        literalPath(node.arguments[0]);
    });
  } else if (file.endsWith('.css')) {
    for (const match of source.matchAll(/url\(\s*['"]?([^)'"\s]+)|@import\s+['"]([^'"]+)['"]/g)) {
      const value = match[1] || match[2];
      if (!/^(?:data:|https?:|#|var\()/.test(value)) paths.set(value, false);
    }
  } else {
    for (const match of source.matchAll(/(?:src|href)\s*=\s*['"]([^'"]+)['"]/g)) {
      if (!/^(?:https?:|data:|#|$)/.test(match[1])) paths.set(match[1], false);
    }
  }
  for (const [reference, browser] of paths) {
    references++;
    const target = path.resolve(path.dirname(file), reference.split(/[?#]/)[0]);
    try {
      await stat(target);
    } catch {
      if (browser) {
        try {
          await stat(path.resolve('src', reference));
          continue;
        } catch {
          /* Report both contexts as missing. */
        }
      }
      errors.push(`${file}: missing ${reference}`);
    }
  }
}
if (errors.length) {
  process.stderr.write(errors.join('\n') + '\n');
  process.exitCode = 1;
} else process.stdout.write(`Checked ${references} module, Worker, stylesheet and HTML references.\n`);
