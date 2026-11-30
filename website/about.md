---
title: 关于 CubeBricks
description: CubeBricks 的制作方向、AI 辅助开发方式、当前边界与反馈入口。
---

# 一个仍在长大的 Minecraft 工作台

CubeBricks 想把制作中会反复改变的东西留在工程里：生成结构的参数与修改器、图层与帧的关系、UV 改版的对照、关键姿态与中间的运动方式。

当前它是一个以 Windows 桌面为发行目标的 Beta 项目。官网展示现有能力，教程解释如何操作，深入参考记录格式与实现边界。它与 Blockbench 是独立项目，BBModel 是两者交换数据的入口之一。

## 关于 vibe coding

CubeBricks 的开发大量使用 AI 辅助编程，包括实现、重构、测试和排查。具体需求、交互细节与实际工程反馈持续推动迭代。

这并不保证每一种模型和导出场景都已经验证完毕。网站中的功能描述以当前实现为准，配图取自实机；没有完成的部分会明确说明。对游戏行为、复杂曲线或特殊格式的判断，仍需实际资源验证。

## 现在还没做完什么

- 通用网格模型和独立图像项目还没有完整制作流程。
- 独立 Bone 可以编辑，但尚未绑定或驱动模型；当前教程不把它作为 IK／蒙皮功能介绍。
- 粒子接入动画事件预览，没有独立管理窗口，也不模拟完整游戏世界。
- 声音事件播放、动画控制器、游戏实体挂接与部分显示设置仍在开发。

当前优先继续完善已有制作流程的稳定性、兼容性与编辑体验。这里没有承诺尚未发布功能的完成日期。

## 反馈与参与

遇到问题时，在 [GitHub Issues](https://github.com/Lazy-Pillow-Minecraft/CubeBricks/issues) 提供软件版本、模型格式、操作步骤和尽量小的可复现工程。也可以通过页面底部的编辑链接改进教程。

[源码仓库](https://github.com/Lazy-Pillow-Minecraft/CubeBricks) · [参与与反馈说明](https://github.com/Lazy-Pillow-Minecraft/CubeBricks/blob/master/CONTRIBUTING.md) · [常见问题](/guide/faq)
