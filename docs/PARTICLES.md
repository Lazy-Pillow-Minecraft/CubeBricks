# 动画粒子预览

[文档中心](README.md) · [English](PARTICLES.en.md) · [项目首页](../README.md)

当前入口是动画 JSON 的 `particle_effects` 事件，不增加粒子管理窗口。
在动画管理中使用现有「导入动画」按钮，可以同时选择动画 JSON、粒子定义
JSON、实体资源定义 JSON 和粒子 PNG。也可以先后导入这些依赖。

## 资源与事件

内置资源来自 [Mojang 官方样本 v1.26.60.5](https://github.com/Mojang/bedrock-samples/tree/v1.26.60.5/resource_pack/particles)：
192 个粒子定义、36 张引用贴图及 10 份实体别名表，新增资源约 311 KiB。
运行环境由 CB 自行实现，参考[官方组件文档](https://mojang.github.io/bedrock-samples/Particles.html)，
没有使用 Snowstorm 或 Blockbench 的粒子库，也没有把样本资源当作原版引擎代码。
固定来源、许可和复现方法见[资源说明](../src/assets/bedrock-particles/README.md)。

事件时间使用秒，可以直接写完整标识符，也可以使用实体定义中的别名：

```json
{
  "format_version": "1.8.0",
  "animations": {
    "animation.example.particles": {
      "loop": true,
      "animation_length": 2,
      "particle_effects": {
        "0.25": {
          "effect": "minecraft:basic_flame_particle",
          "locator": "hand",
          "pre_effect_script": "variable.example = 1;"
        }
      }
    }
  }
}
```

- `locator` 对应模型中同名的 Locator。省略时使用模型原点；写了不存在的
  Locator 会报告缺失，不会改在别处播放。
- `pre_effect_script` 在创建发射器时执行。粒子、发射器和模型动画的变量
  作用域分别管理，不会把粒子中的赋值写回模型动画。
- 别名需要配套的 `minecraft:client_entity.description.particle_effects`。
  名字相同的别名在不同实体中可以有不同含义，CB 不会跨实体猜测。
- 自定义依赖保存于项目内的 `formatData.particleResources`，随 cbmodel 保存；
  原生动画导出保留事件和脚本，不把预览状态或粒子模拟结果烘焙进去。
- PNG 文件选择器不提供完整资源包路径。同次导入按唯一文件名匹配粒子定义
  的贴图路径；不同目录中重名的贴图需要在项目资源数据中明确其路径。

[可直接导入的示例](../examples/particles/animation.particle_demo.json)配有
[粒子定义](../examples/particles/particle_demo.particle.json)，选中两份文件一起导入即可。
示例从模型原点发射，无需额外定位器；项目需要至少一个组。

## 模拟与画面

支持点、盒、球、圆盘、自定义和实体包围盒发射；瞬发、持续、手动发射；
一次、循环和表达式寿命；初始速度、自旋、动态加速度、阻力、参数化运动、
Kill Plane；线性、Bezier、Bezier Chain 和 Catmull–Rom 参数曲线；颜色渐变、
粒子贴图手翻书、寿命事件和级联粒子事件。

模拟使用原生方块单位，在显示边界转换为 CB 像素和 X 轴方向。
发射器的局部位置、局部旋转和速度继承分别计算；定位器跟随骨骼姿态，
面朝向使用独立正交基，避免受到动画缩放造成的扭曲。
相机朝向、看向相机、方向轴对齐和发射器平面等 11 种 billboard 朝向均有实现。
材质提供裁切透明、普通混合和加法混合；使用 CB 的深度缓冲，不进入模型选择。

播放、暂停和定位共享同一份瞬态预览。固定步长为 1/60 秒；跳转或倒退会用
固定随机种子重新模拟，循环时再次触发事件，普通相机重绘不会重复发射。
长距离跳转分批处理；没有存活发射器的空白区间直接跳过。
粒子不进入模型、撤销历史或网格导出。预览上限为 4096 个粒子、128 个发射器，
级联深度最多 8 层，防止损坏资源造成无限生成。

## 当前边界

- CB 没有 Minecraft 游戏世界。碰撞和方块检测已有独立环境接口，但普通
  编辑器预览没有地形提供者，不会伪造方块检测结果。实体发射包围盒使用模型
  静态包围盒近似，不是游戏实体碰撞盒。
- 依赖游戏状态的查询需要外部值。缺失查询、定义、贴图或定位器会汇总到
  当前动画名字旁的警告提示中。
- 动态物品／方块图集使用中性贴图；光照不还原游戏场景。画面允许近似，
  不宣称与原版原生引擎逐帧一致。
- 声音事件、动画控制器和游戏实体挂接尚未实现。粒子事件已接入动画时间轴，
  不代表这些其他系统也已完成。

## 结构与验证

`src/particles` 分为资源、表达式、曲线、发射形状、模拟、定位器、朝向、渲染
和动画事件桥。Molang 的解析和安全执行复用公共运行环境，粒子编译缓存和
每个粒子的变量作用域单独管理。

```sh
npm run test:particles
```

测试包含固定加速度／阻力解析结果、局部空间跟随、曲线、发射表面分布、
11 种朝向的正交性、定位器轴转换、时间轴往返与循环、资源持久化和 192 份
原版定义的有限值检查。隐藏 Electron 测试验证动画入口、真实 WebGL 像素、
透明背景和贴图染色，不操作用户的可见窗口。
