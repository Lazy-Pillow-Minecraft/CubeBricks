import { defineConfig } from 'vitepress'
import { readFileSync } from 'node:fs'

const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))

export default defineConfig({
  lang: 'zh-CN',
  title: 'CubeBricks',
  description: 'CubeBricks 官方网站：Minecraft 建模、UV、图层绘画与组动画工作台。下载当前版本，了解制作流程，查阅实机图文教程。',
  base: '/CubeBricks/',
  cleanUrls: true,
  srcExclude: ['README.md'],
  lastUpdated: true,
  locales: {
    root: { label: '简体中文', lang: 'zh-CN' },
    en: {
      label: 'English', lang: 'en-US',
      description: 'CubeBricks: a Minecraft modeling, UV, layered painting and group animation workspace. Downloads, workflows and tutorials.',
      themeConfig: {
        nav: [
          { text: 'Features', link: '/en/features' },
          { text: 'Workflows', link: '/en/workflow' },
          { text: 'Learn', items: [
            { text: 'Getting started', link: '/en/guide/' },
            { text: 'Illustrated tutorials (中文)', link: '/guide/start' },
            { text: 'English user guide', link: 'https://github.com/Lazy-Pillow-Minecraft/CubeBricks/blob/master/docs/USER_GUIDE.en.md' }
          ] },
          { text: 'Download', link: '/en/download' },
          { text: 'Updates', link: '/en/changelog' },
          { text: 'About', link: '/en/about' }
        ],
        outline: { level: [2, 3], label: 'On this page' },
        langMenuLabel: 'Change language',
        editLink: {
          pattern: 'https://github.com/Lazy-Pillow-Minecraft/CubeBricks/edit/master/website/:path',
          text: 'Edit this page on GitHub'
        },
        lastUpdated: { text: 'Last updated', formatOptions: { dateStyle: 'medium' } },
        docFooter: { prev: 'Previous page', next: 'Next page' },
        darkModeSwitchLabel: 'Appearance', lightModeSwitchTitle: 'Switch to light theme', darkModeSwitchTitle: 'Switch to dark theme',
        sidebarMenuLabel: 'Menu', returnToTopLabel: 'Back to top',
        footer: { message: 'CubeBricks · Minecraft modeling, painting and animation', copyright: `${version} · Screenshots captured from the app · Independent of Blockbench` },
        notFound: { title: 'Page not found', quote: 'This page is unavailable. The illustrated tutorials are currently in Chinese.', linkLabel: 'Go to the English homepage', linkText: 'English homepage' }
      }
    }
  },
  head: [
    ['link', { rel: 'icon', type: 'image/png', href: '/CubeBricks/icon.png' }],
    ['meta', { name: 'theme-color', content: '#9061c9' }],
    ['meta', { property: 'og:site_name', content: 'CubeBricks' }],
    ['meta', { property: 'og:image', content: 'https://lazy-pillow-minecraft.github.io/CubeBricks/hero-banner.png' }],
    ['meta', { name: 'twitter:card', content: 'summary_large_image' }]
  ],
  themeConfig: {
    logo: '/icon.png',
    siteTitle: 'CubeBricks',
    // Guides are not mirrored yet. Native language menus link to each locale's
    // homepage instead of producing nonexistent /en/guide/... counterparts.
    i18nRouting: false,
    langMenuLabel: '切换语言',
    outline: { level: [2, 3], label: '本页内容' },
    nav: [
      { text: '功能', link: '/features' },
      { text: '制作流程', link: '/workflow' },
      { text: '教程', items: [
        { text: '从零开始', link: '/guide/start' },
        { text: '实机操作图解', link: '/guide/workspace' },
        { text: '深入参考', link: '/reference/' }
      ] },
      { text: '下载', link: '/download' },
      { text: '更新', link: '/changelog' },
      { text: '关于', link: '/about' }
    ],
    sidebar: {
      '/guide/': [
        { text: '入门', items: [
          { text: '安装与第一个项目', link: '/guide/start' },
          { text: '认识工作区', link: '/guide/workspace' },
          { text: '吸附与快捷键速查', link: '/guide/shortcuts' },
          { text: '完成第一个小模型', link: '/guide/first-model' }
        ] },
        { text: '制作模型与贴图', items: [
          { text: '建模、分组与修改器', link: '/guide/modeling' },
          { text: '修改器连续图解', link: '/guide/modifiers' },
          { text: 'UV、模板与平铺', link: '/guide/uv' },
          { text: '画笔与浮动像素', link: '/guide/painting' },
          { text: '图层、色卡与手翻书', link: '/guide/layers' },
          { text: 'Minecraft 皮肤绘画', link: '/guide/skin' }
        ] },
        { text: '制作动画', items: [
          { text: '组动画与时间轴', link: '/guide/animation' },
          { text: '缓动与自定义曲线', link: '/guide/curves' },
          { text: 'Molang 与变量', link: '/guide/molang' },
          { text: '动画粒子事件', link: '/guide/particles' }
        ] },
        { text: '完成与排障', items: [
          { text: '保存、历史与导出', link: '/guide/save-export' },
          { text: '设置与资源包', link: '/guide/settings' },
          { text: '常见问题与当前边界', link: '/guide/faq' }
        ] }
      ],
      '/reference/': [
        { text: '深入参考', items: [
          { text: '参考文档索引', link: '/reference/' },
          { text: '完整操作手册', link: '/reference/user-guide' },
          { text: '功能与格式速查', link: '/reference/features' },
          { text: '文件格式与恢复', link: '/reference/formats' },
          { text: 'UV 批量重排', link: '/reference/uv-remap' },
          { text: 'Molang 支持范围', link: '/reference/molang' },
          { text: '粒子事件预览', link: '/reference/particles' }
        ] },
        { text: '扩展与开发', collapsed: true, items: [
          { text: '启动与构建', link: '/reference/getting-started' },
          { text: '资源包管理', link: '/reference/addons' },
          { text: '语言与字体包', link: '/reference/resource-packs' },
          { text: 'Shape 包', link: '/reference/shape-packs' },
          { text: '代码架构', link: '/reference/architecture' }
        ] }
      ]
    },
    socialLinks: [{ icon: 'github', link: 'https://github.com/Lazy-Pillow-Minecraft/CubeBricks' }],
    search: { provider: 'local', options: {
      miniSearch: { options: { tokenize: (text: string) => Array.from(
        new Intl.Segmenter('zh-CN', { granularity: 'word' }).segment(text.toLowerCase())
      ).filter(part => part.isWordLike).map(part => part.segment) } },
      locales: { root: { translations: {
      button: { buttonText: '搜索文档', buttonAriaLabel: '搜索文档' },
      modal: { noResultsText: '没有找到相关内容', resetButtonTitle: '清空',
        displayDetails: '显示摘要', footer: { selectText: '选择', navigateText: '切换', closeText: '关闭' } }
    } }, en: { translations: {
      button: { buttonText: 'Search', buttonAriaLabel: 'Search the site' },
      modal: { noResultsText: 'No results found', resetButtonTitle: 'Clear search', displayDetails: 'Show details',
        footer: { selectText: 'Select', navigateText: 'Navigate', closeText: 'Close' } }
    } } } } },
    editLink: {
      pattern: ({ filePath }) => filePath.startsWith('reference/')
        ? 'https://github.com/Lazy-Pillow-Minecraft/CubeBricks/tree/master/docs'
        : `https://github.com/Lazy-Pillow-Minecraft/CubeBricks/edit/master/website/${filePath}`,
      text: '在 GitHub 上改进此页'
    },
    lastUpdated: { text: '最后更新', formatOptions: { dateStyle: 'medium' } },
    docFooter: { prev: '上一页', next: '下一页' },
    darkModeSwitchLabel: '外观', lightModeSwitchTitle: '切换到浅色', darkModeSwitchTitle: '切换到深色',
    sidebarMenuLabel: '目录', returnToTopLabel: '返回顶部',
    footer: { message: 'CubeBricks · Minecraft 建模、绘画与动画工作台', copyright: `${version} · 界面配图为实机截图 · 与 Blockbench 为独立项目` }
  }
})
