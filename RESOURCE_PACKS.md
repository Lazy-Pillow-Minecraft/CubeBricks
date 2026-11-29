# CubeBricks 资源包

[文档中心](docs/README.md) · [English](RESOURCE_PACKS.en.md) · [返回 README](README.md) · [附加包索引](docs/ADDON_PACKS.md) · [Shape 包编写规范](SHAPE_PACKS.md)

本文对应 **0.2.4-beta**。桌面版在「设置 → 一般 → 管理资源包」加入、移除、排序和重新加载。「打开文件夹」打开当前类别目录；字体在「设置 → 外观」选择，语言在「设置 → 一般」选择。

内置简中、繁中、英语及 `ja`、`ko`、`es`、`pt-BR`、`fr`、`de`、`ru`、`it`，共 11 种离线语言；默认跟随系统，手动选择会保存。系统字体和内置语言不必另装资源包。

三类包共用管理窗口，但各自存于工作空间的 `shapepacks/`、`languagepacks/`、`fontpacks/`。移除时包会被移到 `removed-packs/`，可手动移回。排序决定同类包的加载顺序；语言代码重复时，靠前的包先注册。包可在清单中点「↻」热重载；清单是否显示此按钮由包的 `hotReload` 设置决定（默认开启）。

## 语言包

语言包可以是单个 JSON。以下以覆盖部分内置法语译文为例，不必为了使用法语而安装此包：

```json
{
  "code": "fr",
  "label": "Français",
  "hotReload": true,
  "translations": {
    "ui.settings": "Paramètres",
    "ui.new": "Nouveau",
    "ui.save": "Enregistrer",
    "ui.preparing-facecount": "Préparation de {0} faces…"
  }
}
```

`code` 使用语言标记，`translations` 使用稳定的 `ui.*` ID。`src/common/config/ui-text-catalog.json` 列出 ID 与简繁英源文案，其他内置译文见 `src/common/i18n/locales/`。动态参数保留 `{0}`、`{1}` 等占位符。旧版以原文为键的包仍可读取，新包使用 ID。

同代码包可以覆盖新增八种内置语言的指定词条，未覆盖项继续用内置译文；全新外部语言缺失项回退原文。语言选择器每个代码只出现一次，移除覆盖包后恢复内置版。

ZIP 根目录可放 `language.json`；或放含 `code`、`label`、可选 `translationsFile` 的 `package.json`，另放 `translations.json`。允许外包一层文件夹。

`npm run i18n:extract` 更新原始词条和稳定 ID。新增八种语言的本地译文表在 `scripts/i18n/`，`npm run i18n:build` 编译到 `src/common/i18n/locales/`，`npm run test:i18n` 检查覆盖、参数与切换。原始 ID 引用不会因移除中文原文而被提取脚本删除。详见[翻译源说明](scripts/i18n/README.md)。

## 字体包

Fusion Pixel 已拆成独立的 [Fusion-Pixel-12px.zip](packs/Fusion-Pixel-12px.zip)，不再放进软件安装包。要试用它，在资源包管理器切到「字体包」，点「加入包」选择该 ZIP，然后在「设置 → 外观 → 界面字体」选择 Fusion Pixel 12px。也可以点「打开文件夹」把 ZIP 放进 `fontpacks/`，再点「重新整理」。旧版曾选用内置像素字体的设置，在检测到这个包时会自动转为该包；未安装时使用系统字体。

可直接加入 `.ttf`、`.otf`、`.woff` 或 `.woff2` 文件。多文件字体请制作 ZIP，将字体文件放入包内任意子目录；可以加一份 `package.json` 指定显示名称与版本：

```json
{ "name": "My font", "version": "1.0.0", "hotReload": true }
```

多文件字体会按当前界面语言优先使用文件名带 `zh_hant`、`zh_hans`、`ja` 或 `ko` 的文件，然后使用 `latin`，最后回退系统字体。可参照 Fusion Pixel 字体包的命名方式区分字形子集。

## Shape 包

Shape ZIP 的结构与 JS 定义见 [SHAPE_PACKS.md](SHAPE_PACKS.md)。管理窗口可安装 ZIP；已有的文件夹包仍会从 `shapepacks/` 读取。Shape 包会执行 JavaScript，请只安装可信包。
