# CubeBricks

<p align="center"><img src="src/assets/shortcut-icon.png" alt="CubeBricks" width="72" height="72"></p>

**Minecraft 建模、图层绘画与动画编辑工作台 · 0.2.4-beta**

[官网 / Website](https://lazy-pillow-minecraft.github.io/CubeBricks/) · [English website](https://lazy-pillow-minecraft.github.io/CubeBricks/en/) · [实机教程 / Tutorials](https://lazy-pillow-minecraft.github.io/CubeBricks/guide/start) · [与 BB 的流程差异 / Workflows](https://lazy-pillow-minecraft.github.io/CubeBricks/workflow) · [下载与校验 / Download](https://lazy-pillow-minecraft.github.io/CubeBricks/download) · [简体中文](#简体中文) · [English](#english) · [文档中心 / Documentation](docs/README.md) · [更新日志 / Changelog](docs/RELEASES.md) · [Issues](https://github.com/Lazy-Pillow-Minecraft/CubeBricks/issues)

## 简体中文

CubeBricks 是一个面向 Minecraft 的桌面编辑器，把 Cube／程序化 Shape 建模、UV、图层绘画、修改器和组动画放在同一个项目中。当前发布目标为 Windows x64，仍处于 beta 开发阶段。

### 从这里开始

| 使用软件 | 了解功能 |
| --- | --- |
| [启动、安装与打包](docs/GETTING_STARTED.md)<br>区分安装包、开发版启动器和源码运行。 | [功能与格式边界](docs/FEATURES.md)<br>查看哪些模型格式可用，以及当前尚未完成的部分。 |
| [操作教程](docs/USER_GUIDE.md)<br>建模、UV、绘画、时间轴和快捷键。 | [0.2.4-beta 更新日志](docs/RELEASE_0.2.4-beta.md)<br>相较 0.2.3-beta，包含期间热修。 |

完整目录见 [文档中心](docs/README.md)，扩展与代码开发从 [贡献指南](CONTRIBUTING.md) 开始。

### 现在能做什么

- **建模与 UV**：Cube、组、Locator、参数化 Shape、贝塞尔、修改器及格式约束；支持 `.bbmodel` 交换和相应格式的原生模型 JSON／Java。
- **图层绘画**：二维／三维笔刷、屏幕空间绘画、对称、像素选区变换、色卡、蒙版、平铺和手翻书贴图；Minecraft 皮肤模板保留原始 UV。
- **组动画**：关键帧时间轴、前后差异、GeckoLib 缓动、Molang、自定义函数／贝塞尔／控制点曲线、左右翻转复制，以及 Java 动画源码导出。
- **预览与工作区**：独立骨骼树编辑、动画粒子事件预览、多项目与停靠卡片、分支历史，以及 `.cbuv` 批量贴图重排。
- **离线界面**：简中、繁中、英语、日语、韩语、西班牙语、葡萄牙语（巴西）、法语、德语、俄语、意大利语；主题、快捷键、Shape／语言／字体包可扩展。

### 获取与运行

已拿到 `CubeBricks-v0.2.4-beta-win-x64-setup.exe` 时，直接运行安装向导即可，不需要安装开发依赖。[官网下载页](https://lazy-pillow-minecraft.github.io/CubeBricks/download)列出当前安装包与 SHA256，[独立版本页](https://github.com/Lazy-Pillow-Minecraft/CubeBricks/releases/tag/v0.2.4-beta)保存更新说明和校验附件。原有 `beta` 下载入口继续保留；`dist/` 构建产物不随源码提交。

从源码启动：安装 Node.js 后，在仓库根目录执行：

```powershell
git clone https://github.com/Lazy-Pillow-Minecraft/CubeBricks.git
cd CubeBricks
npm install
npm start
```

安装过依赖后也可双击仓库内的 `CubeBricksStart.exe`。它是使用本地 Electron 的开发版启动器，与完整安装包不同。自行打包可运行 `build-installer.bat`，自动日期热修可运行 `build-hotfix.bat`。详细条件和命令见 [启动与构建](docs/GETTING_STARTED.md)。

### 使用前了解的边界

Bone 目前是可编辑的独立骨骼树，尚未绑定或驱动模型几何。粒子通过动画事件预览，没有独立管理界面，也不等于完整游戏世界模拟。声音事件、动画控制器和游戏实体挂接尚未完成；通用网格、独立图像项目和显示设置仍有占位入口。Java 方块／物品与皮肤项目不提供组动画，GeckoLib 作为基岩版实体的导出选项使用。

项目在开发过程中大量使用 AI 辅助编程（vibe coding），并结合自动测试与实际反馈迭代。当前仍可能出现兼容性或编辑问题；重要模型请保留独立 `.cbmodel` 备份。反馈时附上版本、复现步骤和最小示例，见 [反馈与贡献](CONTRIBUTING.md)。

## English

**Minecraft modeling, layered painting and animation workspace · 0.2.4-beta**

CubeBricks combines cubes and procedural shapes, UVs, layered painting, modifiers and group animation in one desktop project. Windows x64 is the current release target; the app is still in beta.

| Start using the app | Explore the project |
| --- | --- |
| [Install, run and build](docs/GETTING_STARTED.en.md)<br>Installer versus development launcher and source setup. | [Features and format limits](docs/FEATURES.en.md)<br>Supported workflows and unfinished areas. |
| [User guide](docs/USER_GUIDE.en.md)<br>Modeling, UVs, painting, timeline and shortcuts. | [0.2.4-beta changes](docs/RELEASE_0.2.4-beta.en.md)<br>Compared with 0.2.3-beta, including hotfixes. |

Find all guides in the [documentation hub](docs/README.en.md), or use [Contributing](CONTRIBUTING.md#english) for development and bug reports.

### Current capabilities

- **Modeling and UVs:** cubes, groups, locators, parametric shapes, Bézier elements, modifiers, format constraints, `.bbmodel` exchange and supported native model JSON/Java.
- **Layered painting:** 2D/3D brushes, screen-space painting, symmetry, pixel transforms, palettes, masks, tiled and flipbook textures, plus UV-preserving Minecraft skin templates.
- **Group animation:** timeline editing, incoming/outgoing key values, GeckoLib easings, Molang, function/Bézier/control-point curves, mirrored keys and Java animation source export.
- **Preview and workspace:** independent bone-tree editing, animation particle events, project tabs, docks, branching history and `.cbuv` batch texture remapping.
- **Offline interface:** Simplified/Traditional Chinese, English, Japanese, Korean, Spanish, Brazilian Portuguese, French, German, Russian and Italian; configurable themes/shortcuts and Shape, language and font packs.

### Install or run from source

The [website download page](https://lazy-pillow-minecraft.github.io/CubeBricks/download) lists the current installer and SHA256 checksum. The [version release](https://github.com/Lazy-Pillow-Minecraft/CubeBricks/releases/tag/v0.2.4-beta) contains release notes and verification files, while existing `beta` download links remain available. Run `CubeBricks-v0.2.4-beta-win-x64-setup.exe` directly; installed builds do not need development dependencies. Build artifacts in `dist/` are not committed to the source repository.

To run from source, install Node.js, clone the repository, then run `npm install` and `npm start` in its root. After dependency installation, `CubeBricksStart.exe` is another way to start the local Electron development build. Use `build-installer.bat` for an installer or `build-hotfix.bat` for an automatically dated hotfix; see [Getting started](docs/GETTING_STARTED.en.md).

### Current limits and development

Bone elements do not yet bind to or drive geometry. Particle preview uses animation events, has no separate manager, and does not simulate a complete game world. Sound events, animation controllers and game entity integration are unfinished. Generic mesh projects, standalone image projects and Display Settings still include placeholders. Java Block/Item and Skin projects have no group-animation mode; GeckoLib is a Bedrock Entity export option.

Development makes extensive use of AI-assisted programming (vibe coding), automated tests and hands-on feedback. Keep separate `.cbmodel` backups for important work. Report the version, reproduction steps and a minimal example through [Contributing](CONTRIBUTING.md#english).
