# CubeBricks 程序结构

[文档中心](docs/README.md) · [English](ARCHITECTURE.en.md) · [返回 README](README.md) · [操作教程](docs/USER_GUIDE.md) · [附加包索引](docs/ADDON_PACKS.md)

[动画开发前的结构与性能审查（2026-11-05）](docs/PRE_ANIMATION_AUDIT_2026-11-05.md) 记录本机量测、已确认瓶颈、资源生命周期问题和接入动画前的改造顺序。

[第一轮优化结果（2026-11-06）](docs/OPTIMIZATION_2026-11-06.md) 记录已实现的索引排序、组预览、修改器复用、最近撤销、资源清理及其验证边界。

`src/app.js` 是编辑器的组装入口，只负责建立控制器、接入依赖、初始化与启动。状态、工具表、工程分页／文件与日志、停靠、摄像机与参考图、对象属性、主视图手柄与变换交互、UV 编辑与预览、贴图管理与图集、色卡与选色器、三维／二维绘画、绘画对称、刀具、模型截图、纹理模板生成，以及场景层级的渲染、拖动、事件和元素命令，均按职责放入独立模块。新增功能不要写进入口。

## 目录职责

| 位置 | 放置内容 |
| --- | --- |
| `src/common/` | 跨功能的配置定义、注册表、格式约束与既有通用机制。 |
| `src/common/molang/` | 独立 Molang 解释与 Java 语法树转译、查询环境、缓存和诊断；消费者提供上下文。 |
| `src/common/i18n/` | 稳定消息 ID、简繁英源文案、八种附加内置语言、源模板参数与运行时翻译。 |
| `src/vendor/` | 固定版本的第三方离线代码与许可证，不放业务逻辑。 |
| `src/screen/` | 停靠、参考图、列表、选色器和色卡等可见画面及交互。 |
| `src/project/` | 工程分页、工作阶段切换、历史记录与日志协调。 |
| `src/utils/` | 数学、Shape 共用几何、排版与性能记录工具；`dom/` 单独放置不依赖项目状态的界面辅助函数。`index.js` 向外部 Shape Pack 暴露公共计算工具。 |
| `src/editor/` | 编辑器共享状态、工具注册与刀具等建模交互。 |
| `src/paint/` | 笔画、对称关联等绘画领域逻辑。 |
| `src/animation/` | 关键帧数据和原生格式交换、采样计划、独立姿态缓存、矩阵与网格批次、虚拟时间轴和编辑交互。 |
| `src/particles/` | 原生粒子资源、独立 Molang 作用域、固定步长模拟、定位器与朝向、WebGL 显示和动画事件桥；不写入模型、历史或网格导出。详见[粒子预览](docs/PARTICLES.md)。 |
| `src/texture/` | 贴图生成、图层与像素处理。 |
| `src/render/` | WebGL 场景、预览与渲染资源。 |
| `src/shapes/` | Shape 注册与各 Shape 的生成实现。 |
| `src/model.js` | 当前模型数据与 Blockbench 交换逻辑；新增的独立数据算法逐步迁往 `src/model/`。 |
| `electron/` | 桌面程序、文件和工程日志；不直接依赖渲染器 DOM。 |
| `scripts/` | 检查、专项测试、预览与打包工具。`scripts/i18n/` 放本地编写的译文源，编译结果随应用提供。 |

`src/editor/toolbox/` 将操作栏、交互协调和模型变换分开。缩放拖动使用固定的起始快照，按当前吸附精度重新计算预览，避免连续舍入积累误差。翻转复用模型烘焙的几何与 UV 变换；程序化对象记录局部镜像状态而不拆成 Cube。操作通过注册的独立 ID 接入现有撤销。`src/screen/outliner/object-icons.js` 统一新建菜单与场景层级的类型图标映射。

## 动画播放与历史

动画播放共用场景帧队列。`sampling-plan.js` 保留活动表达式与通道游标，`matrices.js` 按骨骼及父级版本更新矩阵；`mesh-batches.js` 按设备矩阵容量和顶点预算建立共享批次，透明内容与修改器实例保留原提交顺序。时间轴只实例化可见行与关键帧。纯动画撤销通过 `restore-state.js` 恢复变动数据，保留模型和 GPU 几何；持久化日志仍按原队列执行。`npm run test:animation` 包含渲染逐像素对比与大时间轴检查。

## 新代码约定

### 按职责分类与资源生命周期

文件迁移只调整模块、样式与 Worker 的引用路径，界面行为和保存格式不随目录分类变化。当前子目录约定如下：

| 领域 | 子目录 |
| --- | --- |
| `src/animation/` | `curves/` 纯曲线算法；`keys/` 关键帧与过渡；`timeline/` 时间轴；`ui/` 属性与面板；`preview/` 采样与网格；`io/` 格式交换；`molang/` 表达式接入；`editing/` 编辑协调。 |
| `src/texture/` | `assets/` 资产；`layers/` 图层；`frames/` 手翻书；`uv/` 模板与 UV；`resize/` 调整尺寸；`image/` 独立贴图；`save/` 保存证明；`export/` 导出。 |
| `src/screen/` | `viewport/` 主视图；`gizmo/` 手柄；`bone/` 骨骼编辑；`controls/` 共用控件；`settings/` 设置；`layout/` 停靠与拖动；`outliner/` 场景层级；`uv/` UV 预览。 |
| `electron/` | `journal/` 历史与工作线程；`io/` 模型／贴图文件；`settings/` 本地设置与附加包。主窗口和预加载仍在根目录。 |
| `scripts/tests/` | `animation/`、`model/`、`paint/`、`texture/`、`resources/`、`storage/`、`ui/`。维护检查放在 `scripts/maintenance/`。 |

控制器通常与窗口同寿命，项目缓存则必须由项目关闭路径显式释放。`forgetProject` 清理对应项目的记录、预览、异步图片和面板引用；采样器的 `release` 丢弃计算环境，`reset` 仅重置同一播放会话。贴图播放队列只允许仍启用且有帧的资产持有刷新时钟。不要用永久 Map 记录关闭对象，也不要让异步完成回调重新创建已释放的 GPU 资源。

`npm run format` 统一自有源码格式，`npm run format:check` 检查格式，`npm run check` 检查语法、模块图、Worker、样式和 HTML 引用。第三方代码、生成资产与构建产物不参与全量格式整理。性能与资源回归使用 `npm run test:resources`；本轮边界与测量见[长期运行审查](docs/CODE_AUDIT_2026-12-03.md)。

### 0.2.4-beta 新增模块边界

- `animation/keys/key-sides.js` 管理关键帧进入／离开侧与禁用时暂存的后侧数据；`record-key.js` 先插入并切分原过渡，再记录手柄偏移，避免预览松手后改变运动。
- `animation/keys/mirror.js` 和 `mirror-curves.js` 处理目标组匹配、数值符号及曲线镜像，不把场景树改名逻辑写进时间轴 DOM。
- 自定义曲线的编辑数据、函数与拟合分开。`drawing-native-source.js` 提供 Java 模组实体的解析曲线，`transition-export.js` 处理原生动画两侧补偿，`blockbench-channel.js` 写标准 BBModel 通道，`java-export.js` 生成 Java 类。格式差异由 `common/core/animation-format.js` 查询，不复制一套编辑器状态。
- `common/molang/java.js` 和 `java-runtime.js` 负责表达式转译及生成的支持代码，不依赖动画界面；未知语法明确失败。
- `common/core/cube-inflate.js` 按每轴尺寸正负计算膨胀，预览和导出复用同一规则。动画渲染将 Mipmap 表面与屏幕宽度线条分开提交，保持原有深度语义。
- `common/i18n/builtins.js` 注册离线语言；`app-config.js` 处理语言解析、外部覆盖及动态模板。源模板不执行代码，文件名等用户数据作为参数保留。`screen/controls/select-labels.js` 只负责单行标签和溢出滚动，保持原生选择交互。

语言与配置验证见 `test:i18n`、`test:config`；动画与 Java 互操作验证见 `test:animation`、`test:animation-java-export`。新模块应继续遵循下面的依赖与存储约定。

1. 先按层分到 `common`、`screen`、`utils` 或领域目录，再按功能归档；不要建立含糊的 `misc.js`。通用计算与 DOM 辅助分目录存放，后者不得读取编辑器项目状态。
2. 依赖方向为 `utils/common/model → 功能模块与 screen → app.js`。功能模块不可反向导入 `app.js`。界面控制器需要编辑器操作时，由入口注入明确的回调。
3. 可变的功能内部状态留在控制器内，仅暴露必要读写界面。共享编辑状态放 `src/editor/state.js`，不要复制第二份。
4. 数据计算与画面事件分开；纯计算函数写直接测试。对工程有影响的操作仍须登记操作 ID，并保持日志测试覆盖。
5. 新增 `.js`、`.mjs` 或 `.cjs` 无须手改检查清单：`npm run check` 会递归检查 `src/`、`electron/` 和 `scripts/`。功能测试则加入相应的 `test:*` 指令。

## 入口边界

`common/core/format-hooks.js` 提供 Shape 和修改器定义共用的空默认格式接口及对象上下文；它不反向依赖注册表或模型。`procedural-format.js` 负责 Shape 参数与生成 Cube 的格式适配，`modifier-format.js` 负责利用前序结果约束修改器。预览仅处理求值数据，旋转折算不改变实时面的身份；`model/format-materialization.js` 将模组实体的方向转成组旋转，`model/formats/procedural-format-export.js` 将 Java 的组姿态落成合法 Cube 数据。细分编辑比较适配后的基础几何，避免把格式补偿误存成用户编辑。扩展接口见 [Shape 包规范](SHAPE_PACKS.md#可选的格式适配)。

`model/formats/` 将 Java JSON、基岩 geometry 和带完整性校验的 Java 模型层分开实现，模型格式注册表通过 `nativeExport` 声明原生导出能力。`project/export-dialog.js` 选择格式，`native-export-controller.js` 编排先贴图、后模型的流程；桌面路径解析和图片写入放在 `electron/io/native-model-io.cjs`、`texture-files.cjs`。`texture/save/save-state.js` 只在内容变化时更新状态，像素校验由专用 Worker 串行执行，避免 PNG 重编码误报和拖动视图时重新处理图像。

贴图导出由 `texture/export/export-bake.js` 连接已有几何烘焙结果；`export-plan.js` 负责引用解析、周期范围复用、最小公倍数和图集／箱型布局，`export-raster.js` 负责独立快照合成与像素烘焙，`export-progress.js` 管理延迟显示的进度窗。格式注册表用 `singleTexture` 声明合并规则。导出不依赖当前帧选择、全局图层光栅缓存或可编辑画布，不向工程写入烘焙结果。

`app.js` 保留少量转发函数，以处理各控制器间的初始化顺序与回调循环；具体操作实现不应回流入口。移动功能时应保持操作 ID、日志与导入／导出测试覆盖。操作 ID 测试会递归扫描整个 `src/`，新模块不会因离开入口而漏出记录审核。

## 贴图模板与图层边界

`src/texture/uv/template-controller.js` 负责收集 Cube 面、打包新 UV、绘制模板与更新面指派；它不应直接实现图层合成规则。勾选保留图层时，来源图层及组的结构会复制到新贴图，图片层的像素逐层重排，遮罩 UID 改指向新层；最终合成仍使用 `src/common/core/texture-features.js` 的图层管线。关闭时使用原本的合成单张模板流程。图层资产的加载、启用与预览刷新则由 `src/texture/assets/asset-controller.js` 负责。

`src/texture/frames/frame-elements.js` 管理独立帧；`animation.frames` 内的 `layerUids`、`visibility` 和 `paintLayerUid` 分别保存关联、帧内显隐和绘画目标。`frame-links.js` 解析根组、后代与祖先范围；列表、连线和播放分别由三个独立控制器管理。进度与播放状态属于运行时，FPS 与渐变设置属于贴图。显示合成缓存最多四帧并复用脏区域更新，帧渐变混合预合成图像；原像素和蒙版来源不改写。`src/paint/eyedropper.js` 共用不含光照的取色管线，三维按深度跳过全透明命中。

## 日志线程与视图更新

`electron/main.cjs` 管理窗口、项目所有权和逐项目操作队列；`journal-service.cjs` 将日志调用转交 `journal-worker.cjs`，实际快照、文件读写、撤销和归档沿用 `project-journal.cjs`。工作线程完成或失败时同步返回状态与错误；确认顺序、原子写入和恢复校验不因后台执行而放宽。

`project-retention.cjs` 通过项目目录内的 `workspace_state` 原子保存持久化标记，独立于编辑历史；该文件不进入导出归档。自动丢弃入口在主进程再次检查标记，未知或损坏的标记按保留处理。首页与模型页签有不同类型，首页不建立日志，也不捕获模型工作阶段。

`project_settings` 保存项目历史上限，并随两种归档模式导出。项目选项将模型信息变更与历史设置分开提交，后者使用独立设置接口和已有的项目写入队列，不新增事务或清空重做。历史比较忽略旧快照内的上限字段；恢复模型时保留当前设置。

`electron/journal/history-marks.cjs` 验证并原子保存节点标记；标记接口复用项目写入队列。前端的 `history-mark-shapes.js` 共用图形路径，`history-mark-editor.js` 管理标记表单并调用已有选色器。历史窗口用逆视图比例保持标记及标签的屏幕尺寸，标签按用户文本渲染，`R` 快捷键只作用于最上层历史窗口，聚焦动画结束后停止调度。

`journal-import.cjs` 对大型归档分阶段还原：先写当前事务、元素快照、贴图和必要计数，再在后台写其余不可变历史；撤销可直接读取待写记录。导入原档和恢复标记暂存于项目目录，意外中断后可续写，完成后清理。关闭和再次导出会等待必要写入完成，历史未就绪时延后裁剪，避免与后台导入冲突。

`archive-index.cjs` 按 CBM2 索引读取和校验当前所需的压缩块、文件和图片，保留有界的解压块缓存，避免显示模型前解压全部历史。新归档将当前快照集中排列在前，历史记录随后；文件内容和校验规则保持不变。

`journal-history.cjs` 读取完整历史森林，负责按全局序号裁剪及单节点／整分支删除；`journal-history-storage.cjs` 处理跨根路径与按内容去重的根贴图基准。先准备恢复数据，再提交删除索引；加载时也会依据索引规范化尚未完成物理清理的父指针。`src/project/history-layout.js` 以迭代算法按末端数分配圆周空间，并均分每段直线上的节点间距；`history-dialog.js` 只在历史变化时重绘，普通点的屏幕直径为线宽的 2 倍，命中查询使用最终位置的空间索引，断开的根用虚线连接虚拟中心。

手柄通过 `src/utils/dom/svg-markup.js` 保留 SVG 节点并更新坐标与路径，拓扑改变时才重建。`src/utils/performance-monitor.js` 提供短时采样，`electron/main-performance.cjs` 记录主线程延迟及进行中的操作。`scripts/profile-viewport-input.cjs` 可使用临时项目执行自动基准；详细测量见[性能排查记录](docs/CODE_AUDIT_2026-11-01.md)。
