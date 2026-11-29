# 动画粒子事件

本节介绍动画事件的粒子导入与预览。

## 粒子先从动画事件接入

在动画管理使用「导入动画」，可同时选择动画 JSON、粒子定义 JSON、实体别名配置和粒子 PNG，也可分次导入。当前没有独立粒子管理窗口。

最小事件示例：

```json
{
  "format_version": "1.8.0",
  "animations": {
    "animation.demo.flame": {
      "animation_length": 2,
      "loop": true,
      "particle_effects": {
        "0.25": { "effect": "minecraft:basic_flame_particle" }
      }
    }
  }
}
```

先打开至少有一个组的实体模型再导入。示例在 0.25 秒从模型原点发射；提供 `locator` 时按模型同名 Locator 跟随。写了不存在的定位器会报缺失，不会自行换到原点。

## 预览的边界

内置粒子定义来自固定的 Mojang 官方样本快照，运行环境由 CB 实现。运动、轴向和 billboard 朝向按组件处理；画面是近似渲染，不宣称原版引擎逐帧一致。

没有 Minecraft 地形提供者时不伪造碰撞结果。依赖缺失、未知别名、贴图和查询会汇总到动画警告。声音播放、动画控制器和游戏实体挂接尚未实现。

自定义资源随 `.cbmodel` 保存，原生导出保留事件与脚本，不把模拟粒子烘成几何。完整字段和可导入示例见[粒子参考](../reference/particles)。
