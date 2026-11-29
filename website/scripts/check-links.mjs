import { readFile, readdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../.vitepress/dist/', import.meta.url))
const walk = async directory => (await Promise.all((await readdir(directory, { withFileTypes: true })).map(entry =>
  entry.isDirectory() ? walk(path.join(directory, entry.name)) : path.join(directory, entry.name)))).flat()
const html = (await walk(root)).filter(file => file.endsWith('.html'))
const failures = [], cache = new Map()
let checked = 0
for (const file of html) {
  const content = await readFile(file, 'utf8')
  for (const match of content.matchAll(/(?:href|src)="([^"<>]+)"/g)) {
    const href = match[1].replaceAll('&amp;', '&')
    if (/^(?:[a-z]+:|\/\/)/i.test(href)) continue
    const base = new URL(`https://docs.invalid/CubeBricks/${path.relative(root, file).split(path.sep).join('/')}`)
    const url = new URL(href, base)
    if (!url.pathname.startsWith('/CubeBricks/')) { failures.push(`${file}: outside base: ${href}`); continue }
    let target = path.join(root, decodeURIComponent(url.pathname.slice('/CubeBricks/'.length)))
    if (url.pathname.endsWith('/')) target = path.join(target, 'index.html')
    else if (!path.extname(target)) target += '.html'
    if (!await stat(target).then(s => s.isFile()).catch(() => false)) { failures.push(`${file}: missing: ${href}`); continue }
    checked++
    if (url.hash && target.endsWith('.html')) {
      if (!cache.has(target)) cache.set(target, await readFile(target, 'utf8'))
      const id = decodeURIComponent(url.hash.slice(1))
      if (id && !cache.get(target).includes(`id="${id}"`)) failures.push(`${file}: missing anchor: ${href}`)
    }
  }
}
if (failures.length) { console.error(failures.join('\n')); process.exitCode = 1 }
else console.log(`Checked ${html.length} HTML pages and ${checked} local links/assets.`)
