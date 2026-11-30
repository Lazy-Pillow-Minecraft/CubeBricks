---
title: 与 Blockbench 的制作流程差异
description: 从重复结构、UV 改版和动画过渡三个情景，了解 CubeBricks 与 Blockbench 的操作组织方式。
---

# 同一件事，换一种组织方式

如果你已经熟悉 Blockbench，Cube、组、UV 和动画通道都不会陌生。CB 的一些区别，出现在**关系怎么保存、修改在哪里发生、导出前保留哪些信息**这些环节。

下面以 CB 0.2.4 Beta 为准，对照 BB 官方文档描述的常见操作。具体版本与插件会改变 BB 的流程，比较不代表某项功能只存在于 CB。

<WorkflowComparison />

## 哪些习惯可以直接带过来

- 先选正确的 Minecraft 模型格式，再开始建立元素。
- 用组组织可独立运动的部分，并检查枢轴和层级。
- 在三维视图与 UV 视图之间核对贴图，遇到共享 UV 时留意像素复用。
- 动画仍然围绕组的移动、缩放和旋转通道展开。

BB 自身也支持绘画、UV 模板、动画曲线与 Molang。CB 并不是因为把这些功能放在同一个软件里才有区别；下面这些具体操作更值得试一次。

## 在 CB 里，先记住这几件事

| 你要做的事 | CB 的做法 | 对应图解 |
| --- | --- | --- |
| 调整重复结构的分布 | 修改器保留在源元素或组上，内嵌轴点有自己的移动、旋转手柄 | [修改器连续图解](/guide/modifiers) |
| 改模型之后迁移旧贴图 | 批量 UV 重排自动记录 `.cbuv`，在首页工具箱处理多组贴图 | [UV 批量重排](/reference/uv-remap) |
| 让某一段动画更有弹性 | 选两帧之间的线，单独修改这段过渡 | [缓动与曲线](/guide/curves) |
| 插入帧但尽量保持原运动 | 插帧先切分过渡；能保留的内置曲线继续保留，其余生成自定义函数 | [动画教程](/guide/animation) |
| 改用另一种制作思路 | 在圆盘历史中回到节点，后续操作形成另一条分支 | [保存与历史](/guide/save-export) |
| 做贴图序列帧 | 用连接线把图层／图层组分配给帧，帧参与独立计算 | [图层与手翻书](/guide/layers) |

<Screenshot src="/screenshots/modifier-handle.png" alt="CB 内嵌对称轴点在主视图中的操作手柄" caption="修改器的轴点也可以直接在主视图操作。" />

## BBModel 是交换入口，CBModel 是完整工程

可以把已有 `.bbmodel` 导入 CB，继续检查模型、UV 和动画。导出 `.bbmodel` 时，会生成目标能够使用的标准数据；CB 特有的曲线编辑信息也会尽量保留在扩展字段里。

**两个编辑器并不共享所有内部数据结构。** 修改器、分支历史、项目色卡、图层与特殊曲线，不能假设经过任意第三方修改后仍能完整往返。保留一份 `.cbmodel` 作为继续编辑的工程，再导出交付文件。

## 选择工具时，也看当前边界

CB 当前主要围绕 Minecraft 的 Cube 模型、图层绘画和组动画。通用网格和独立图像入口仍未完成，独立 Bone 不会驱动模型，声音事件、动画控制器和完整游戏环境也尚未实现。BB 的通用模型、导出格式和插件生态覆盖更广的使用情景，选择时应以实际项目需要为准。

[查看 CB 格式支持](/features) · [查看当前限制](/guide/faq) · [下载与试用](/download)

## 对照资料

BB 部分参考其官方 [界面与操作概览](https://blockbench.net/wiki/guides/blockbench-overview-tips/)、[动画表达式](https://blockbench.net/wiki/guides/animation-expressions/)和[格式列表](https://blockbench.net/wiki/blockbench/formats/)。CB 部分对应本网站的实机图解与当前源码。资料核对日期：2026-11-30。
