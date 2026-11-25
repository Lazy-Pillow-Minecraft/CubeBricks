# Molang 支持库

[English](MOLANG.en.md) · [返回 README](../README.md) · [架构概述](../ARCHITECTURE.md)

## 分层与离线依赖

解释器采用 MIT 许可的 [@bridge-editor/molang 2.0.2](https://github.com/bridge-core/molang)。官方 ESM 文件与许可证放在 `src/vendor/molang/`，固定版本随软件提供；运行时不联网，也不需要新增打包器。

- `src/common/molang/runtime.js`：独立运行环境、查询注册、变量、表达式缓存和诊断，不依赖动画、DOM 或编辑器状态。
- `ast.js`：约束表达式结构、读写范围及运行步数。
- `builtins.js`：上游数学函数的适配，包括骰子循环、随机整数和角度插值；不修改第三方源文件。
- `source.js`：坐标转换时改变表达式结果的符号。复杂程序只调整返回值，不把赋值和 `return` 塞进算术括号；兼容较早保存的符号包装。
- `src/animation/pose-sampler.js`：向通用环境提供动画时间，按帧求值并缓存所有组的姿态。

依赖方向为 `vendor → common/molang → animation`。后续功能应创建自己的 `MolangRuntime` 并注册所需查询，不要引用动画控制器，也不要共用一个全局可变解释器。

## 公共接口

```js
import { MolangRuntime } from './src/common/molang/runtime.js';

let previewSpeed = 1;
const runtime = new MolangRuntime({
  queries: { anim_time: 0, speed: () => previewSpeed },
  variables: { strength: 2 },
  context: { enabled: 1 }
});
runtime.registerQuery('anim_time', 0.5);
const value = runtime.evaluate('math.sin(q.anim_time * 180) * v.strength', {
  fallback: 0,
  thisValue: 0,
  location: { feature: 'example' }
});
```

`setQueries`／`registerQuery` 注册常量或由调用方提供的查询函数；`setContext` 提供只读上下文；`setVariables` 设置持久变量，`getVariable` 读取变量；`setArrays` 提供数组。支持完整命名和 `q/v/t/c` 别名。`captureVariables`／`restoreVariables` 用于消费者自己的预览重算或重置。

`evaluate` 返回有限数值，失败时使用调用方给出的默认值。`diagnostics` 提供去重且有数量上限的诊断，可附带来源位置；`clearDiagnostics` 清空诊断。`clearCache` 清空 AST 缓存。默认缓存上限为 256，单个表达式运行预算为 32768 步；源码和结构也有上限。错误不会通过每帧弹窗刷屏，失败的赋值程序会回滚本次变量修改。

查询与上下文不可由表达式赋值，临时变量每次表达式执行前清空，普通变量只存在于当前运行环境。解释器执行 AST，不使用 `eval` 或 `new Function`；宿主函数仅由软件代码通过查询接口提供。

## 动画接入

“变量”是独立停靠卡片，默认与场景层级叠放，也可拖出。每项包含字段、显示名称、描述和值，支持新增与移除，随项目保存并参与撤销／重做。字段可填写 `query.custom_speed`、`variable.move_turn`、`context.strength`，或使用 `q`／`v`／`c` 缩写；不带命名空间的字段按 `variable` 处理。名称和描述只用于管理，表达式始终通过字段引用。

这里的数值提供给编辑器的 Molang 预览、只读结果、补全和动画列表的警告检查。`query` 与 `context` 是只读输入，`variable` 作为预览初始值，定位或切换项目时重置。字段去重按完整字段与缩写的对应关系判断；内置时间字段和查询函数不能被覆盖。此配置随 `.cbmodel` 保存，不写入原生动画 JSON，也不替代游戏内的数据提供逻辑。

帧属性中的移动、缩放、旋转可分别展开：标题一行，X、Y、Z 各占一行。上方输入框始终单行，长 Molang 显示横向滚动条，也可按 Shift＋滚轮左右查看；数值仍按原规则滚轮调节。

选中一个输入框后，下方空白区域显示同一项的联动编辑器，两处均可编辑。单行 Molang 初次载入下方时按语句换行并缩进，已有多行源码保留其排版；仅选择或查看不会改写关键帧。浅色只读首行显示当前帧的计算结果，复用动画采样缓存，避免重复执行变量赋值；数值内容不显示这一行。下方支持 Enter 延续缩进、Tab 缩进和 Shift＋Tab 取消缩进。

表达式按查询、变量、函数、数字和运算符分别着色；输入时在光标位置显示补全列表，用 ↑／↓ 切换、Tab 插入选中项，Esc 关闭列表。列表位置会考虑缩进、换行及文本滚动。修改即时预览，保留表达式原文，一次连续的文本编辑作为一次撤销。

当前可计算位移、旋转、缩放及其 `pre/post` 中的表达式，支持线性和 Catmull-Rom 采样。原生 `blend_weight` 用于姿态权重，`anim_time_update` 控制播放时间推进。

提供的预览查询：

| 查询 | 编辑器中的含义 |
| --- | --- |
| `query.anim_time` | 当前动画位置，单位秒，使用编辑帧率换算。 |
| `query.life_time` | 预览运行时长；定位时从指定时间重新开始，播放循环时继续累计。 |
| `query.delta_time` | 当前播放更新的秒数；手动定位时为 0。 |
| `query.key_frame_lerp_time` | 正在采样的关键帧区间比例。 |

其他游戏查询需要由使用者注册。编辑器不凭空模拟移动速度、生命值、装备、方块和实体世界；问题通过动画列表名称右侧的原色警告图标提示，悬浮查看详情和表达式来源。未选中的动画也会检查语法和缺失查询，检查不执行表达式、不影响预览状态。可使用 `??` 显式提供缺省值。

常见缺失数据、语法、括号、参数、赋值、非数值结果和运行上限错误使用当前界面语言显示，切换语言会更新提示。字段名称、运算符与原始语句保持原样；新引擎错误尚未匹配翻译时保留其原始详情。语言包可通过 `ui.molang-error-*`、`ui.molang-type-*` 翻译键覆盖这些说明。

同一帧的渲染、手柄与属性读取共用姿态缓存，不会反复执行变量自增。当前帧修改后重算会从该帧起始变量状态开始；定位、切换动画或项目时重置预览环境。相同帧的随机采样稳定，标量随机缩放只计算一次，并保持各轴一致。

活动动画的采样计划直接保留编译结果，不受通用 AST 缓存的容量淘汰影响。表达式失败回退和同帧重算使用变量／数组单元的写入日志，只记录实际发生的修改，并保持数组别名关系；不会为每条表达式或每一帧复制全部变量。顺序播放使用通道游标，跳转使用二分查找。

表达式仍以原文保存在项目和原生附加数据中。预览值不替换关键帧，不进入工作历史，也不烘焙到导出文件。声音／粒子和 timeline 事件触发、延迟规则、实体相对旋转、动画控制器与游戏挂接仍未实现；这不是完整的 Minecraft 运行环境。

## 更新与验证

离线依赖的复现步骤及校验信息见 [vendor 说明](../src/vendor/molang/README.md)。导入脚本只接受固定 SHA-512 的官方发布包，并复制 ESM 与许可证。

```sh
npm run test:molang
npm run test:animation
npm run check
```

验证包含数学及角度单位、别名、查询函数、变量与临时作用域、空值合并、缓存与隔离、错误回退和循环预算，以及动画时间、插值、权重、标量随机、连续播放、原文保存和文件往返。
