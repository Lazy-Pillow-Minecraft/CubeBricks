---
title: 下载 CubeBricks
description: 获取 CubeBricks 0.2.4 Beta Windows x64 安装包、SHA256 校验信息、更新说明与历史发行文件。
---

# 下载 CubeBricks

当前提供 **Windows x64** 安装包。安装后即可使用，不需要另外安装 Node.js 或开发依赖。

<DownloadPanel />

## 第一次使用

1. 下载安装包并运行安装向导。
2. 打开 CubeBricks，选择与你的交付目标一致的模型格式。
3. 从[第一个小模型](/guide/first-model)开始，或者导入已有 `.bbmodel`。
4. 用 `.cbmodel` 保留可继续编辑的工程；完成后再导出模型与贴图。

## 这次重新打包包含什么

- 修复多层对称修改器在 Java 格式下拖拽时反复求解的问题。
- 几何范围检查复用当前求值结果，避免为边界判断生成完整 UV 和模型对象。
- 移动画笔对称轴点不再重建整套模型，固定 Java 范围框不再触发完整校验。
- 恢复自动宽度下拉框的文字和箭头，保留固定宽度与长文本滚动。

[完整 0.2.4 Beta 更新内容](/changelog)

## 历史文件与源码

[GitHub Releases](https://github.com/Lazy-Pillow-Minecraft/CubeBricks/releases) 提供版本说明与发行附件。原有 `beta` 地址继续保留旧安装文件和兼容下载入口，独立版本页记录本版安装包和校验信息。

GitHub 自动生成的 Source code 压缩包是源码，不是 Windows 安装包。开发版启动、构建和资源包说明见[深入参考](/reference/getting-started)。

macOS 和 Linux 当前没有发布可直接安装的正式构建。版本标记仍为 Beta，当前能力与未完成部分见[功能支持](/features)。
