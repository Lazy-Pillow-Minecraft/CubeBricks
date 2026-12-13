// Keep the detailed reference in one place: the repository's existing Markdown.
// The website copies it only at build time, rewriting local links for Pages.
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL("../..", import.meta.url))
const output = path.join(root, 'website/reference')
const sources = {
  'docs/USER_GUIDE.md': ['user-guide', '完整操作手册'],
  'docs/FEATURES.md': ['features', '功能与格式速查'],
  'docs/GETTING_STARTED.md': ['getting-started', '启动与构建'],
  'docs/FORMATS_AND_RECOVERY.md': ['formats', '文件格式与恢复'],
  'docs/UV_REMAP.md': ['uv-remap', 'UV 批量重排'],
  'docs/MOLANG.md': ['molang', 'Molang 支持范围'],
  'docs/PARTICLES.md': ['particles', '粒子事件预览'],
  'docs/ADDON_PACKS.md': ['addons', '资源包管理'],
  'RESOURCE_PACKS.md': ['resource-packs', '语言与字体包'],
  'SHAPE_PACKS.md': ['shape-packs', 'Shape 包'],
  'ARCHITECTURE.md': ['architecture', '代码架构'],
  'docs/RELEASE_0.2.5-beta.md': ['release-0-2-5', '0.2.5 Beta 完整更新日志'],
  'docs/RELEASE_0.2.4-beta.md': ['release-0-2-4', '0.2.4 Beta 完整更新日志']
}
const repository = 'https://github.com/Lazy-Pillow-Minecraft/CubeBricks/blob/master/'
await mkdir(output, { recursive: true })
for (const [source, [slug, title]] of Object.entries(sources)) {
  let markdown = await readFile(path.join(root, source), 'utf8')
  // The illustrated tutorial deliberately excludes the unfinished Bone / IK flow.
  if (source === 'docs/USER_GUIDE.md') markdown = markdown.replace(/\n### 独立 Bone 编辑[\s\S]*$/, '\n')
  // Existing documents use ordinary Markdown links; code blocks are kept intact.
  markdown = markdown.split(/(```[\s\S]*?```)/g).map((part, index) => index % 2 ? part :
    part.replace(/\]\(([^\s)]+)\)/g, (match, href) => {
      if (/^(?:[a-z]+:|#|\/\/)/i.test(href)) return match
      const [file, fragment] = href.split('#')
      const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(source), file))
      const suffix = fragment ? `#${fragment}` : ''
      if (sources[resolved]) {
        const localFragment = fragment ? `#${/^\d/.test(fragment) ? '_' : ''}${fragment}` : ''
        return `](/reference/${sources[resolved][0]}${localFragment})`
      }
      if (resolved === 'README.md' || resolved === 'docs/README.md') return '](/reference/)'
      return `](${repository}${resolved}${suffix})`
    })
  ).join('')
  await writeFile(path.join(output, `${slug}.md`), `---\ntitle: ${title}\n---\n\n${markdown}`, 'utf8')
}
await writeFile(path.join(output, 'index.md'), `# 深入参考\n\n这里收录仓库中持续维护的详细文档。首次使用建议先读[操作教程](/guide/start)，遇到具体参数或文件问题再查阅本节。\n\n${Object.values(sources).map(([slug, title]) => `- [${title}](./${slug})`).join('\n')}\n\n这些页面在构建时从仓库原文同步，避免两份文档各自变化。历史更新说明见 [GitHub 版本记录](https://github.com/Lazy-Pillow-Minecraft/CubeBricks/releases)。\n`, 'utf8')
console.log(`Synced ${Object.keys(sources).length} reference documents.`)
