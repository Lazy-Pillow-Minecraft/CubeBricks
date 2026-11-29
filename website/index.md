---
layout: home
title: 从第一个 Cube 开始
hero:
  name: CubeBricks
  text: 把想法搭成模型
  tagline: 建模、UV、像素绘画与组动画。按实际制作顺序，认识你的 Minecraft 工作台。
  image:
    src: /icon.png
    alt: CubeBricks 图标
  actions:
    - theme: brand
      text: 从零开始
      link: /guide/start
    - theme: alt
      text: 下载 0.2.4-beta
      link: https://github.com/Lazy-Pillow-Minecraft/CubeBricks/releases/download/beta/CubeBricks-v0.2.4-beta-win-x64-setup.exe
features:
  - title: 把形体搭起来
    details: 从 Cube、组和程序化 Shape 入手，使用枢轴、坐标系与修改器整理模型。
    link: /guide/modeling
    linkText: 学习建模
  - title: 把颜色画上去
    details: 生成 UV 模板，在模型或二维贴图上绘画，再用图层、色卡和手翻书组织画面。
    link: /guide/painting
    linkText: 学习绘画
  - title: 让组动起来
    details: 在时间轴上编辑关键帧与过渡线，用缓动、Molang 或控制点曲线设计运动。
    link: /guide/animation
    linkText: 学习动画
---

<div class="cb-home-intro">

## 界面与教程一起看

配图均为实机截图。

<Screenshot src="/screenshots/animation.png" alt="紫晶主题下的 CubeBricks 动画工作区" caption="组、关键帧、属性与主视图在同一个工作区内协作。" />

<div class="cb-paths">
  <a href="./guide/first-model"><strong>第一次使用</strong><span>安装 → 建立项目 → 做一个小模型 → 生成贴图 → 保存工程。</span></a>
  <a href="./guide/uv"><strong>已有模型，准备绘画</strong><span>确认 UV → 选择贴图 → 建立图层 → 画笔与选区 → 导出图片。</span></a>
  <a href="./guide/curves"><strong>已有模型，准备动画</strong><span>整理组和枢轴 → 关键帧 → 过渡曲线 → 变量 → 导出动画。</span></a>
</div>

## 当前能做到哪里

本教程对应 **0.2.4-beta**。Java 方块／物品、基岩实体、基岩方块、Java 模组实体与 Minecraft 皮肤各有自己的格式限制。通用模型和独立图像入口仍是占位；独立 Bone 尚不绑定模型；声音、动画控制器与游戏实体挂接尚未实现。

CubeBricks 在开发中使用 AI 辅助编码与迭代，仍需通过实际模型与目标游戏验证结果。教程会把已经实现的操作和当前边界分别写清楚。完整范围见[常见问题与当前边界](./guide/faq)，技术细节见[深入参考](./reference/)。

</div>
