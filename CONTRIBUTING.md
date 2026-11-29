# 反馈与贡献 / Contributing

[简体中文](#简体中文) · [English](#english) · [项目首页](README.md) · [文档中心](docs/README.md)

## 简体中文

### 报告问题

在 [Issues](https://github.com/Lazy-Pillow-Minecraft/CubeBricks/issues) 描述所用版本、模型格式与版本选项、复现步骤、预期结果和实际结果。与绘画相关时说明二维／三维、普通／屏幕空间、贴图尺寸和图层情况；与动画相关时说明通道、过渡类型及 GeckoLib／Molang 预览状态。

能附最小 `.cbmodel`、原始导入文件或截图时更容易定位。分享前请移除不便公开的内容；损坏恢复问题请先保留原工作目录副本，再用副本复现，不要只删除某几个日志或贴图文件。性能问题可用默认 `Ctrl+Shift+F12` 记录，并说明录制期间的操作。

### 修改代码或文档

1. 按[启动与构建](docs/GETTING_STARTED.md)安装依赖，在独立测试项目中复现问题。
2. 先查[程序结构](ARCHITECTURE.md)，把数据计算、领域逻辑、界面和桌面文件操作放到对应模块；涉及模型变更时保留撤销和保存语义。
3. 描述一个明确问题、修改后的行为和验证结果。纯文档修改检查链接、代码路径与说明是否对应当前版本；历史发布说明保留当时语境。
4. 按改动选择检查，而不是把所有测试当成日常必跑清单：

| 改动范围 | 验证入口 |
| --- | --- |
| JS／模块结构 | `npm run check` |
| 模型、格式或修改器 | `npm run test:model`，必要时追加对应功能测试 |
| 绘画或渲染 | `npm run test:render`，选择笔刷／选区相关专项测试 |
| 动画 | `npm run test:animation`；Java 转译另见 `test:animation-java-export` |
| 保存、恢复与历史 | `npm run test:journal` |
| 界面语言 | `npm run test:i18n`，译文源说明见[这里](scripts/i18n/README.md) |
| 停靠／主题／快捷键 | `npm run test:config` |

Shape、语言与字体扩展可优先使用[附加包接口](docs/ADDON_PACKS.md)。贡献翻译时保留 `ui.*` ID、参数占位符和技术字段；内置新语言的译文源在 `scripts/i18n/`，编译后文件在 `src/common/i18n/locales/`。

项目大量使用 AI 辅助开发。无论代码如何产生，提交说明应能解释实际行为、已执行的验证和仍存在的限制；不要把生成的说明当作已经验证的结果。

## English

### Reporting a problem

Use [Issues](https://github.com/Lazy-Pillow-Minecraft/CubeBricks/issues) with the app version, model format/options, reproduction steps, expected behavior and actual result. For painting, include 2D/3D, ordinary/screen-space mode, texture size and layers. For animation, include channels, transition types and GeckoLib/Molang preview state.

A minimal `.cbmodel`, original import or screenshot helps. Remove private content before sharing. Preserve a copy of the entire working directory before investigating recovery failures; do not delete individual journal or texture files. Default `Ctrl+Shift+F12` records a performance report; describe the actions performed during recording.

### Code and documentation changes

Follow [Getting started](docs/GETTING_STARTED.en.md) and reproduce in a separate test project. Use the [architecture guide](ARCHITECTURE.en.md) to place calculations, feature logic, UI and desktop I/O in their owning modules. Preserve undo/save behavior for project changes. Explain the concrete problem, resulting behavior and validation performed.

Run checks appropriate to the change: `check` for modules, `test:model` for geometry/formats, `test:render` for painting/rendering, `test:animation` for animation, `test:animation-java-export` for Java translation, `test:journal` for history, `test:i18n` for languages, and `test:config` for docks/themes/shortcuts. See [package.json](package.json) for focused suites. Documentation-only changes need working links and accurate references, not the full application test suite.

Prefer the [add-on interfaces](docs/ADDON_PACKS.en.md) for Shape, language and font extensions. Translation changes must preserve stable IDs, placeholders and technical fields; [local translation sources](scripts/i18n/README.md) compile into `src/common/i18n/locales/`.

The project uses AI-assisted development extensively. Whatever produces a change, describe its actual behavior, executed validation and remaining limits; generated descriptions are not evidence that a check passed.
