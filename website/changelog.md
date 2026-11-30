---
title: 更新记录
description: CubeBricks 当前 Beta 版本的新增功能、修复与历史版本说明。
---

# 更新记录

## 0.2.4 Beta · 2026-11-30

这是在 0.2.3 Beta 之后汇总动画、绘画、工程和界面改进的版本，包含期间的热修。

### 本次重新打包

- **嵌套修改器拖拽**：一次求值内复用修改器适配、源 Cube 与堆栈结果，去掉重复路径的格式几何检查。覆盖最多八层叠加的回归用例。
- **几何检查**：范围与旋转约束只计算需要的几何，避免分配整套模型、UV 和编辑元数据；重复旋转分解使用有界缓存。
- **轴点与参考框**：绘画对称轴点不重建模型；修改器轴点只检查相应修改器，并在一次拖拽内复用不变的输入。固定 Java 范围框不再反复求解整个项目。
- **下拉框**：恢复自动宽度控件的文字占宽与箭头位置，保留长文字滚动；固定宽度的菜单维持原尺寸。

### 本版主要内容

- 帧与帧间过渡独立编辑，提供 GeckoLib 缓动、实际 Molang 预览，以及函数、贝塞尔、控制点三种自定义曲线。
- 插帧切分过渡，支持前后差异帧、多选平移／比例缩放、左右翻转复制和帧间线批量粘贴。
- 变量、着色、光标补全、多行表达式编辑与公共数字提取。
- 修正 BBModel 动画交换，增加 Java 模组实体动画源码导出。
- 动画粒子事件预览、`.cbuv` 自动记录与多贴图批量重排。
- 改善绘画、历史、对称、笔刷预览、负尺寸膨胀和 Mipmap 线条，统一下拉菜单并扩展离线语言。

[查看完整 0.2.4 Beta 日志](/reference/release-0-2-4) · [下载当前版本](/download)

## 之前的版本

| 版本 | 主要内容 | 详细说明 |
| --- | --- | --- |
| 0.2.3 Beta | 组动画、关键帧时间轴、循环类型、基岩动画 JSON 导入导出 | [更新日志](https://github.com/Lazy-Pillow-Minecraft/CubeBricks/blob/master/docs/RELEASE_0.2.3-beta.md) |
| 0.2.3 Beta · 11 月 26 日热修 | Molang 编辑、变量、`.cbuv` 与绘画／历史修复 | [热修日志](https://github.com/Lazy-Pillow-Minecraft/CubeBricks/blob/master/docs/RELEASE_0.2.3-beta-hotfix-20261126.md) |
| 0.2.2 Beta 系列 | 工具箱、分组操作、主题、数值框与工作区调整 | [版本记录](https://github.com/Lazy-Pillow-Minecraft/CubeBricks/blob/master/docs/RELEASES.md) |

[查看全部发行文件](https://github.com/Lazy-Pillow-Minecraft/CubeBricks/releases)
