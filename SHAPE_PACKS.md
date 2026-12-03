# CubeBricks Shape 包编写规范

[文档中心](docs/README.md) · [English](SHAPE_PACKS.en.md) · [返回 README](README.md) · [附加包索引](docs/ADDON_PACKS.md) · [架构概述](ARCHITECTURE.md)

桌面版会读取工作空间的 `shapepacks/`。一个包可以是文件夹，或是同样结构的 `.zip`；ZIP 可直接以 `package.json` 为根，也可多包一层总文件夹。包显示名取最外层文件夹／ZIP 的文件名，而不是 `package.json` 里的名称。可在「设置 → 一般 → 管理资源包」直接加入 ZIP、调整顺序、移除或热重载；文件夹包仍可手动放入目录后刷新。

```text
<工作空间>/
  projects/                 新项目的展开式操作记录
  shapepacks/
    MyShapes/               包名为 MyShapes
      package.json
      shapes/
        arch.js
        arch.svg             可选；没有时使用内置 Shape 图标
    AnotherPack.zip
```

`package.json` 是包配置清单，`version` 保存包版本，`shapes` 逐一指出脚本和图标。`hotReload: false` 可隐藏该包的热重载按钮；省略时默认允许。不同包的 Shape ID 仍须全局唯一，不能占用内置 ID。

```json
{
  "version": "1.0.0",
  "shapes": [
    { "id": "sample_arch", "label": "拱门", "file": "arch.js", "icon": "arch.svg" }
  ]
}
```

`file` 和 `icon` 只能是 `shapes/` 内的单一文件名。图标可用 SVG、PNG 或 WebP；省略 `icon` 时使用内置 Shape 通用图标。包内 JS 必须是自包含的 ES module，使用 `export default`，当前不支持相对 `import`；编辑器的共用工具通过 `generate` 的 `utils` 参数提供。每个脚本不超过 128 KiB、整个 ZIP 不超过 16 MiB；单次生成最多 10,000 个 Cube。

```js
export default {
  id: 'sample_arch',                 // 必须和 package.json 一致；存进工程的永久类型 ID
  label: '拱门',                      // 包清单中的 label 用于界面显示
  defaults: { width: 8, height: 8 }, // 新 Shape 的初始 parameters
  fields: [
    { key: 'width', label: '宽度', min: 0.1, step: 0.1 },
    { key: 'height', label: '高度', min: 0.1, step: 0.1 }
  ],
  generate(shape, { Cube, utils }) {
    const width = Number(shape.parameters.width);
    const height = Number(shape.parameters.height);
    const halfWidth = utils.math.vector3.dot3([width, 0, 0], [0.5, 0, 0]);
    return [new Cube({
      name: `${shape.name}_1`,
      position: [-halfWidth, 0, -0.5],
      size: [width, height, 1],
      pivot: [0, height / 2, 0],
      rotation: [0, 0, 0],
      uvMode: shape.uvMode,
      uvNormalized: shape.uvNormalized,
      autoUv: shape.autoUv,
      exported: shape.exported,
      locked: shape.locked,
      shade: shape.shade,
      color: shape.color
    })];
  }
};
```

`generate(shape, api)` 必须同步返回 Cube 数组；也可返回传入 `new Cube(...)` 的普通数据对象。生成的 Cube 使用 Shape 的局部坐标，编辑器在后续统一套用 Shape 自身的 `origin`、`pivot`、`rotation`、父组变换、细分覆盖与修改器。不要在 `generate` 内自行重复加上 `origin`。`shape.parameters` 保存可编辑参数；当前通用属性面板自动呈现 `fields` 中的数值栏位。参数、细分覆盖及 Shape ID 随 `.cbmodel` 保存；未安装对应包时保留数据但不生成几何，重新安装后恢复。

如果三个尺寸参数需要分别对应 X、Y、Z 轴，可以在定义中加入 `dimensionKeys: ['width', 'height', 'depth']`，并在 `fields` 中定义这三个数值参数。属性面板会把它们合成一个三轴尺寸栏，缩放手柄也会分别调整对应的轴。没有声明 `dimensionKeys` 的包仍使用原来的独立数值栏。

`utils` 暴露当前 `src/utils/` 的全部公共模块：`utils.math.vector3`、`utils.math.rotation`、`utils.shape.polyhedronGeometry`、`utils.shape.bezierGeometry`、`utils.shape.javaCurveFit`、`utils.templatePacker`。使用命名空间可避免不同模块的同名函数冲突；新增公共工具时同步更新 `src/utils/index.js`。工具只提供计算，不会替包脚本绕过 Cube 数量和格式约束。

内置 Shape 也按同一注册界面拆分在 `src/shapes/`；多边形、正十二面体、足球和两种贝塞尔各有自己的定义文件，共用几何计算放在 `src/utils/shape/`。

## 表面几何与吸附顶点

生成的 Cube 如果只剩一个未剔除面，会自动沿该面的法向压成零厚度表面，保留该面的坐标、朝向和 UV。细分编辑、烘焙和导出使用同一表面几何；普通 Cube 与包含多个可见面的生成 Cube 不受影响。

拼成多边形的面可声明 `templateEdges`，例如 `faces.up: { templateEdges: [[0, 1]] }`。端点序号使用面的四个 UV 几何角点：左上、右上、左下、右下。新建模板时仅描这些边，其余边使用内部填色；省略时保留完整矩形描边，空数组则只填色。描边随 UV 翻转、旋转、几何镜像和 Java 直角折叠适配；已有纹理直接搬运。该信息只用于程序化面板，不写入导出的 BBModel。

定义可选的 `getSnapVertices(shape, { project, Cube, utils })`，同步返回最多 10000 个有限三维点，例如 `[[0, 0, 0], [0, shape.parameters.height, 0]]`。点使用与 `generate` 相同的 Shape 局部坐标，编辑器统一应用几何镜像、自身姿态、父组和修改器副本变换。普通顶点捕捉与旋转枢轴顶点选择使用这些点，几何边界计算仍使用真实 Cube。进入细分编辑后，各 Cube 恢复使用实际顶点。

不定义方法或返回 `null` 时沿用实际几何顶点；返回 `[]` 时不显示顶点标记。无效返回值或执行错误会回退到实际顶点。此方法应只计算点，不修改 Shape 或项目；其结果随渲染几何缓存复用。内置多边形柱体提供上下轮廓顶点（中空时也包含内圈），十二面体提供 20 个顶点，足球提供 60 个顶点。

## 可选的格式适配

Shape 和修改器注册定义共用 `FormatConstraintDefinition` 的默认接口：`constrainFormat(subject, context)` 默认不处理，`supportsFormat(rules)` 默认返回 `true`。原有包不需要补写方法；需要受限格式支持的包可以覆盖它们。

```js
constrainFormat(subject, context) {
  // 复用内置适配；也可以按自己的几何规则实现。
  return context.utils.format.procedural.constrainBuiltinShape(subject, context);
},
supportsFormat(rules) {
  return true;
}
```

`context` 包含 `phase`、`owner`、`project`、`rules` 和共享 `utils`。`phase: 'parameters'` 的 `subject` 是 Shape 对象，在创建、加载和编辑约束时处理参数；`phase: 'geometry'` 的 `subject` 是生成的 Cube 数组，可以原地调整或返回替换数组。几何计算不能修改源 Shape、项目或外部缓存。存在细分覆盖时，会先适配基础几何，再应用覆盖并重新约束，因此几何方法应当可重复执行而不累计偏差。`toBaseCubes()` 保留原始生成结果，`toFormatBaseCubes()` 提供适配后的细分编辑基准，`toCubes()` 提供最终结果。

`rules` 包含 `javaBlock`、`bedrockBlock`、`moddedEntity`、`version`、`singleAxisRotation`、`rotationStep`、`integerCubeSize`、`allowCubeRotation`、`allowBoxUv` 等能力信息。也可使用 `utils.format.constraints` 中的共用规则函数。不支持的格式应通过 `supportsFormat` 明确返回 `false`，创建入口会禁用，已有对象的数据保留，导出会提示切换格式。

内置适配为 Java 的两种单轴版本拟合合法旋转，保留面对应与 UV；基岩方块整体等比拟合到动态范围；模组实体生成整数尺寸、箱型 UV，烘焙时将方向交给组旋转。两个球体暂不支持 Java 的两种单轴版本。只提供空的默认接口不会自动让任意外部算法符合所有模型格式，包作者仍需决定具体适配方式。

Java 旋转拟合按几何方向和尺寸选择合法角度，保持柱子的截面与物理中心，不将斜柱扩大成包围盒。曲线优先匹配切线；只有旋转误差会使路径离开原截面时，才沿路径细分为更多斜柱，保留原有粗细与连续性。无限制版本仍使用原有几何。

修改器定义使用相同接口，当前在 `parameters` 阶段处理修改器自身数据。上下文额外提供前序结果求值缓存 `evaluation`；内置对称和元素拷贝据此约束轴、角度、份数及节点范围。只读预览使用修改器副本执行，不会把预览计算写进项目历史。该接口目前不意味着开放外部修改器包。

## 安全提示

Shape 脚本会在编辑器进程执行，等同安装程序扩展。只把自己编写或信任来源的包放进 `shapepacks/`；ZIP 格式只是分发封装，不是安全沙盒。加载错误会显示提示并记录在控制台，不会删除工程中的 Shape 数据。
