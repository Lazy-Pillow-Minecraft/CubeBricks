export type ChangeKind = 'added' | 'removed' | 'changed' | 'fixed' | 'improved'
export const changeLabels: Record<ChangeKind, { zh: string; en: string }> = {
  added: { zh: '更新', en: 'Added' }, removed: { zh: '删除', en: 'Removed' },
  changed: { zh: '更改', en: 'Changed' }, fixed: { zh: '修复', en: 'Fixed' }, improved: { zh: '优化', en: 'Improved' }
}
interface Change { kind: ChangeKind; zh: string; en: string }
interface Update {
  id: string; version: string; date?: string; title: { zh: string; en: string }
  source: string; sourceEn?: string; changes: Change[]
}

// Summaries refer to original notes. Dates omitted by those notes stay unset.
export const updates: Update[] = [
  {
    id: 'v0-2-5', version: '0.2.5 Beta', date: '2026-12-13',
    title: { zh: '负型描边、独立贴图和批量转换', en: 'Inverted outlines, standalone textures and batch conversion' },
    source: 'docs/RELEASE_0.2.5-beta.md', sourceEn: 'docs/RELEASE_0.2.5-beta.en.md',
    changes: [
      { kind: 'added', zh: '负型描边修改器支持实时预览、逐面裁剪、合并与烘焙。', en: 'Inverted-shell outlines with live preview, per-face trimming, face packing and baking.' },
      { kind: 'added', zh: '首页工具箱支持批量互转 CBModel 和 BBModel，项目卡片支持复制和转换类型。', en: 'Batch CBModel/BBModel conversion in the home toolbox, plus project-card duplication and format conversion.' },
      { kind: 'added', zh: '独立贴图项目支持无缝平铺绘画，基岩版粒子项目支持导入和播放。', en: 'Standalone texture projects with seamless tiled painting, and Bedrock particle projects with import and playback.' },
      { kind: 'fixed', zh: '修复部分 BBModel 的空模型、动画反向和 GeckoLib／Molang 插值差异。', en: 'Fixed some empty BBModels, reversed animation and GeckoLib/Molang interpolation differences.' },
      { kind: 'improved', zh: '改善数位笔拖动手柄、组实时预览及历史快照保存与恢复。', en: 'Improved pen gizmo dragging, live group previews, and history snapshot saving and recovery.' },
      { kind: 'added', zh: '加入共用编辑核心的 Android 开发预览源码。', en: 'Added Android development preview source sharing the desktop editor core.' }
    ]
  },
  {
    id: 'v0-2-4-rebuild', version: '0.2.4 Beta', date: '2026-11-30',
    title: { zh: '重新打包 · 拖拽性能与下拉框', en: 'Rebuild · transform performance and pickers' },
    source: 'docs/RELEASE_0.2.4-beta.md', sourceEn: 'docs/RELEASE_0.2.4-beta.en.md',
    changes: [
      { kind: 'improved', zh: '多层修改器复用格式适配、源 Cube 与堆栈结果，避免拖拽时反复求解；加入最多八层叠加的回归用例。', en: 'Nested modifiers share adapted data, source cubes and stack results within each evaluation. Regression cases cover up to eight layers.' },
      { kind: 'improved', zh: '范围与旋转检查只计算需要的几何；固定 Java 范围框不再反复验证整个项目。', en: 'Bounds and rotation checks avoid full model and UV allocations. The fixed Java limit guide no longer validates the whole project on every redraw.' },
      { kind: 'fixed', zh: '绘画对称轴点不再触发全模型重建；格式回滚后，拖拽会重新连接实际轴点。', en: 'Painting symmetry anchors no longer rebuild model geometry. Drags reconnect to the live anchor after a format rollback.' },
      { kind: 'fixed', zh: '恢复自动宽度下拉框的文字与箭头，保留固定宽度和长文字滚动。', en: 'Restored labels and arrows in auto-width pickers while preserving fixed widths and scrolling overflow.' },
      { kind: 'added', zh: '官网增加功能展示、BB 流程对比、下载校验、更新记录和项目说明。', en: 'The website gained feature pages, a BB workflow comparison, downloads and checksums, release history and project information.' }
    ]
  },
  {
    id: 'v0-2-4', version: '0.2.4 Beta', date: '2026-11-30',
    title: { zh: '曲线、关键帧与工程工作流', en: 'Curves, keyframes and project workflows' },
    source: 'docs/RELEASE_0.2.4-beta.md', sourceEn: 'docs/RELEASE_0.2.4-beta.en.md',
    changes: [
      { kind: 'added', zh: '帧间线独立编辑过渡，支持 GeckoLib 缓动、Molang 预览、函数、贝塞尔和控制点曲线。', en: 'Editable transition lines, GeckoLib easing, exported-Molang preview, and function, Bézier and control-point curves.' },
      { kind: 'added', zh: '加入前后差异帧、切分曲线、多选时间缩放、左右翻转复制和帧间线批量粘贴。', en: 'Incoming/outgoing key values, curve-preserving insertion, multi-key time scaling, mirrored copying and transition pasting.' },
      { kind: 'added', zh: '动画粒子事件、独立骨骼树和 .cbuv 批量贴图迁移；骨骼尚未绑定模型。', en: 'Animation particle events, independent bone-tree editing and batch .cbuv texture migration. Bones do not yet bind to geometry.' },
      { kind: 'changed', zh: '完善变量、表达式编辑、公共数字提取、Java 动画源码导出与 BBModel 动画交换。', en: 'Expanded variables, expression editing, numeric constant extraction, Java animation source export and BBModel animation exchange.' },
      { kind: 'removed', zh: '移除动画属性的循环下拉菜单，改用动画卡片上的三态循环按钮。', en: 'Removed the animation loop dropdown in favor of a three-state loop button on each animation card.' },
      { kind: 'fixed', zh: '修正负尺寸膨胀、Mipmap 线条、绘画对称、笔刷预览与历史问题，并补充离线语言。', en: 'Corrected signed inflation, Mipmap lines, painting symmetry, brush previews and history, with additional offline UI languages.' }
    ]
  },
  {
    id: 'v0-2-3-hotfix-20261126', version: '0.2.3 Beta · Hotfix', date: '2026-11-26',
    title: { zh: 'Molang 编辑与历史稳定性', en: 'Molang editing and history stability' },
    source: 'docs/RELEASE_0.2.3-beta-hotfix-20261126.md', sourceEn: 'docs/RELEASE_0.2.3-beta-hotfix-20261126.en.md',
    changes: [
      { kind: 'added', zh: 'Molang 求值、语法着色、光标补全、多行编辑、项目变量与问题提示。', en: 'Molang evaluation, syntax highlighting, caret completion, multiline editing, project variables and diagnostics.' },
      { kind: 'added', zh: '.cbuv 对照记录与多贴图批量 UV 重排工具。', en: 'Automatic .cbuv mapping records and a batch texture remapping tool.' },
      { kind: 'improved', zh: '优化动画采样、网格缓存、时间轴和撤销，修复历史请求挂起。', en: 'Improved animation sampling, mesh caching, the timeline and undo, including hung history requests.' },
      { kind: 'fixed', zh: '修复偶数笔刷对称、特殊视角的大白色预览面和动画／变量 SVG 显示。', en: 'Fixed even-sized brush symmetry, oversized white previews at certain angles and animation/variable icons.' }
    ]
  },
  {
    id: 'v0-2-3', version: '0.2.3 Beta', date: '2026-11-21',
    title: { zh: '组动画与关键帧时间轴', en: 'Group animation and the keyframe timeline' },
    source: 'docs/RELEASE_0.2.3-beta.md', sourceEn: 'docs/RELEASE_0.2.3-beta.en.md',
    changes: [
      { kind: 'added', zh: '开放组动画，加入动画管理、帧属性、关键帧时间轴和三种循环方式。', en: 'Introduced group animation, animation management, key properties, the timeline and three loop modes.' },
      { kind: 'added', zh: '支持基岩动画 JSON 导入导出，保留小数时间与累计旋转。', en: 'Bedrock animation JSON import/export with fractional timing and accumulated rotation.' },
      { kind: 'changed', zh: '汇总 0.2.2 之后的工具箱、组解析、贴图尺寸、主题、数值框与工作区改进。', en: 'Combined the toolbox, group dissolution, texture resizing, theme, numeric input and workspace changes since 0.2.2.' }
    ]
  },
  {
    id: 'v0-2-2-hotfix-20261120', version: '0.2.2 Beta · Hotfix', date: '2026-11-20',
    title: { zh: '工具箱、旋转补偿与组操作', en: 'Toolbox, rotation compensation and groups' },
    source: 'docs/RELEASE_0.2.2-beta-hotfix-20261120.md',
    changes: [
      { kind: 'added', zh: '七种旋转补偿，以及正常解析和不补偿旋转两种组解析方式。', en: 'Seven rotation compensation actions and group dissolution with or without rotation compensation.' },
      { kind: 'changed', zh: '翻转同步方向名，修改器烘焙分配方向名；修改器与操作器改用六点拖拽排序。', en: 'Directional naming for flips and modifier baking, plus six-dot drag handles for modifier/operator ordering.' },
      { kind: 'fixed', zh: '完善 Java 旋转与 UV 处理，修正绘画、色卡、参考图及工作区细节。', en: 'Refined Java rotation and UV handling, with painting, palette, reference-image and workspace fixes.' }
    ]
  },
  {
    id: 'v0-2-2-hotfix-20261119', version: '0.2.2 Beta · Hotfix', date: '2026-11-19',
    title: { zh: '变换工具与派生元素编辑', en: 'Transform tools and generated-element editing' },
    source: 'docs/RELEASE_0.2.2-beta-hotfix-20261119.md',
    changes: [
      { kind: 'added', zh: '等比缩放、翻转、90° 旋转和居中工具箱；派生元素可选中并映射编辑源元素。', en: 'Uniform scaling, flipping, quarter turns and centering in the toolbox. Generated geometry can be selected to edit its source.' },
      { kind: 'changed', zh: 'Java 方块可取消区域限制，贴图拉伸时同步调整 UV 并吸附像素格点。', en: 'Optional Java coordinate bounds, and UVs that stretch and snap to pixels alongside resized textures.' },
      { kind: 'fixed', zh: '修复停靠布局持久化与默认色卡排序，统一图标、轴色和工具按钮。', en: 'Restored dock layout persistence and default palette ordering; standardized icons, axis colors and buttons.' }
    ]
  },
  {
    id: 'v0-1-4', version: '0.1.4 Beta', title: { zh: '平铺、手翻书与分支历史', en: 'Tiling, flipbooks and branching history' },
    source: 'docs/RELEASE_0.1.4-beta.md', sourceEn: 'docs/RELEASE_0.1.4-beta.en.md',
    changes: [
      { kind: 'added', zh: '平铺面独立尺寸、接缝绘画、图层与帧多对多关联、逐帧显隐和独立播放。', en: 'Independent tiled-face dimensions, seam painting, layer/frame links, per-frame visibility and independent playback.' },
      { kind: 'added', zh: '导出时烘焙贴图动画，按格式合并单贴图图集；增加可标记的圆盘历史。', en: 'Baked texture animation at export, format-aware single-texture atlases and a markable circular history tree.' },
      { kind: 'fixed', zh: '修复多贴图内容串用，改善复制、实时缩略图与项目持久化。', en: 'Fixed content leaking between textures and improved duplication, live thumbnails and project retention.' }
    ]
  },
  {
    id: 'v0-1-3', version: '0.1.3 Beta', title: { zh: '视图、撤销与绘画反馈', en: 'Viewport, undo and painting feedback' },
    source: 'docs/RELEASE_0.1.3-beta.md', sourceEn: 'docs/RELEASE_0.1.3-beta.en.md',
    changes: [
      { kind: 'improved', zh: '减少视角拖动中的重复计算，复用手柄 SVG，项目日志和历史切换移至工作线程。', en: 'Reduced viewport work, reused gizmo SVG nodes and moved project journal/history work to a worker thread.' },
      { kind: 'fixed', zh: '修复图层还原校验与贴图闪烁，改善二维／三维笔画的实时反馈。', en: 'Fixed layer restoration checks and texture flashing, with better live 2D/3D stroke feedback.' },
      { kind: 'added', zh: '图层向下合并与删除菜单，色卡支持右键改名。', en: 'Merge-down and delete actions for layers, and context-menu palette renaming.' }
    ]
  },
  {
    id: 'v0-1-2', version: '0.1.2 Beta', title: { zh: '应用变换与烘焙修正', en: 'Applied transforms and baking corrections' },
    source: 'docs/RELEASE_0.1.2-beta.md', sourceEn: 'docs/RELEASE_0.1.2-beta.en.md',
    changes: [
      { kind: 'added', zh: 'Cube、组和 Shape 可应用与还原位移、旋转，属性归零时保持外观。', en: 'Apply and restore position/rotation for cubes, groups and shapes while preserving appearance.' },
      { kind: 'fixed', zh: '烘焙保留组层级，修复旋转跨越 180°、撤销手柄和截图刷新。', en: 'Preserved hierarchy when baking and fixed rotation across 180°, undo handles and screenshot refresh.' },
      { kind: 'removed', zh: '该版本暂时关闭皮肤及独立 GeckoLib 新建入口，保留已有项目识别。', en: 'This release temporarily disabled new skin and standalone GeckoLib entries, retaining existing-project recognition.' }
    ]
  }
]
