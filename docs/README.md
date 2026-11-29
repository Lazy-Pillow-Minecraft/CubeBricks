# CubeBricks 文档中心

[在线图文教程](https://lazy-pillow-minecraft.github.io/CubeBricks/) · [English](README.en.md) · [项目首页](../README.md) · [0.2.4-beta 更新日志](RELEASE_0.2.4-beta.md)

当前使用说明以 **0.2.4-beta** 为基准。先按用途选择入口；旧版本日志和性能审查放在后面的历史区域，不作为当前功能状态。

## 使用软件

| 文档 | 什么时候看 |
| --- | --- |
| [启动与构建](GETTING_STARTED.md) | 安装包、源码启动、开发版启动器、浏览器预览和打包命令。 |
| [功能概览](FEATURES.md) | 模型格式支持、主要工作流和未完成的边界。 |
| [操作教程](USER_GUIDE.md) | 保存与历史、建模、UV、图层绘画、骨骼和关键帧。 |
| [文件格式与恢复](FORMATS_AND_RECOVERY.md) | 区分工程、交换文件、原生模型、动画、贴图与工作日志。 |

## 专题与扩展

| 文档 | 内容 |
| --- | --- |
| [UV 重排工具](UV_REMAP.md) | `.cbuv` 自动记录、历史标记、多贴图输入与批量重排。 |
| [Molang 与动画曲线](MOLANG.md) | 表达式、变量、自定义曲线、GeckoLib、Java 转译和预览限制。 |
| [粒子预览](PARTICLES.md) | 动画粒子事件、资源导入、定位器、模拟和渲染边界。 |
| [附加包入口](ADDON_PACKS.md) | Shape／语言／字体三类包的安装位置和规范。 |
| [Shape 包规范](../SHAPE_PACKS.md) | JS 生成器、属性、图标、公共工具与格式适配。 |
| [资源包规范](../RESOURCE_PACKS.md) | 内置语言、覆盖译文、翻译键、字体与本地目录。 |

## 参与开发

- [反馈与贡献](../CONTRIBUTING.md)：最小复现、开发启动、按改动选择验证。
- [程序结构](../ARCHITECTURE.md)：模块归属、依赖方向、动画／绘画／日志边界。
- [翻译源文件说明](../scripts/i18n/README.md)：本地译文表、构建和语言检查。
- [可用命令](../package.json)：各功能测试和构建入口。

## 版本与历史资料

- [全部版本说明](RELEASES.md)：各版本及日期热修的中英文日志。
- [动画前结构与性能审查 · 2026-11-05](PRE_ANIMATION_AUDIT_2026-11-05.md)。
- [第一轮优化结果 · 2026-11-06](OPTIMIZATION_2026-11-06.md)。
- [早期代码审查 · 2026-11-01](CODE_AUDIT_2026-11-01.md)与[早期优化提案](OPTIMIZATION_PLAN.md)。

历史资料保留当时的测量和计划，可能包含后来已经完成的待办。查看当前支持情况请回到功能概览和操作教程。版本日志是源码变更记录，不代表对应安装包已上传到 GitHub Releases。
