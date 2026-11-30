export const homeCopy = {
  zh: {
    update: '11 月 30 日重新打包 · 查看更新',
    leadLabel: '留住可以继续修改的部分', leadTitle: ['先做一份。', '变化交给修改器。'],
    leadText: '柱子要围成一圈，零件要沿几个方向重复，或是整个组都要对称。先保留源结构和分布关系，改尺寸、改形状、移动轴点，再看最终结果。',
    leadLink: '认识 CB 的修改器', leadAlt: '曼陀罗修改器围绕轴点生成重复结构',
    leadCaption: '一份源结构与它的派生结果。配图均为实机截图。',
    compareLabel: '如果你已经用过 Blockbench', compareTitle: '同一件事，换一种组织方式。', compareLink: '完整流程对比', compareIntro: '选一个实际制作情景，看看差别出现在哪一步。',
    studioLabel: '一个项目里的三个工作区', studioTitle: '从形体，到画面，再到运动。', studioAria: '查看工作区', studioLink: '打开这一部分教程',
    views: [
      { name: '建模', src: '/screenshots/modeling.png', title: 'Cube 是起点，关系可以继续保留。', description: '组、枢轴、程序化 Shape 与修改器一起组织模型。不同 Minecraft 格式的限制，在编辑时就参与计算。', link: '/guide/modeling' },
      { name: '绘画', src: '/screenshots/painting.png', title: '在表面落笔，在图层里整理。', description: '二维贴图与三维表面都能绘画。屏幕空间笔刷、像素变换、项目色卡与绘画对称，围绕当前纹理协作。', link: '/guide/painting' },
      { name: '动画', src: '/screenshots/animation.png', title: '先定姿态，再把过渡调到合适。', description: '组动画使用移动、缩放、旋转三条轨道。帧与过渡分别选择，表达式和图形曲线都能继续编辑。', link: '/guide/animation' }
    ],
    uvLabel: 'UV 可以留下改版记录', uvTitle: '旧贴图，搬到新布局。', uvText: '批量重排生成 .cbuv 对照文件。把多组贴图放进工具箱，使用同一份 UV 映射处理它们。', uvAlt: 'UV 批量重排的布局差异预览', uvLink: '查看 UV 重排',
    curveLabel: '关键帧之间，也有编辑对象', curveTitle: '让过渡有自己的位置。', curveText: '直接选择帧间线。内置缓动、自定义函数、贝塞尔和控制点曲线，分别描述两帧之间的运动。', curveAlt: '自定义函数曲线及三轴运动预览', curveLink: '查看动画曲线',
    formatLabel: '面向 Minecraft 的工作台', formatTitle: '选对格式，再开始制作。', formatText: 'Java 方块／物品、基岩实体、基岩方块、Java 模组实体和皮肤绘画，各有对应的 UV、旋转与导出规则。',
    formats: ['Java 方块 / 物品', '基岩版实体 · GeckoLib 导出选项', '基岩版方块', 'Java 模组实体', 'Minecraft 皮肤'], formatLink: '查看支持范围与限制',
    startLabel: '接下来，动手试试', startTitle: '带着你的模型来，或者从第一个 Cube 开始。',
    paths: [
      { title: '第一次使用', text: '安装、建立项目、完成一个小模型。', link: '/guide/first-model' },
      { title: '已有 BBModel', text: '导入工程，核对 UV、层级和目标格式。', link: '/guide/save-export' },
      { title: '获取最新 Beta', text: '安装文件、校验信息和历史发行入口。', link: '/download' }
    ],
    note: 'CubeBricks 是持续迭代的独立项目，开发中大量使用 AI 辅助编程。通用网格、Bone 绑定、声音和动画控制器等仍未完成。', aboutLink: '了解项目与当前边界'
  },
  en: {
    update: 'November 30 rebuild · Release notes',
    leadLabel: 'Keep room for the next edit', leadTitle: ['Build a source.', 'Keep the relationship.'],
    leadText: 'Arrange posts in a circle, repeat a part in several directions, or mirror an entire group. Keep the source and its distribution editable, then change dimensions, reshape parts or move the anchor to see the result.',
    leadLink: 'Explore modifiers (中文)', leadAlt: 'A mandala modifier repeats a source structure around its anchor',
    leadCaption: 'One source structure and its generated copies. Screenshots are captured from the app.',
    compareLabel: 'Already familiar with Blockbench?', compareTitle: 'The same task, organized differently.', compareLink: 'Compare workflows', compareIntro: 'Choose a practical task and see where the workflow changes.',
    studioLabel: 'Three workspaces, one project', studioTitle: 'Shape it. Paint it. Make it move.', studioAria: 'Choose a workspace preview', studioLink: 'Read this tutorial (中文)',
    views: [
      { name: 'Model', src: '/screenshots/modeling.png', title: 'Start with cubes. Keep the relationships.', description: 'Groups, pivots, procedural shapes and modifiers organize the model. Minecraft format limits participate in editing, rather than only appearing at export.', link: '/guide/modeling' },
      { name: 'Paint', src: '/screenshots/painting.png', title: 'Paint on the surface. Organize in layers.', description: 'Work in the texture view or directly on the model. Screen-space brushes, pixel transforms, project palettes and painting symmetry work with the current texture.', link: '/guide/painting' },
      { name: 'Animate', src: '/screenshots/animation.png', title: 'Set the poses. Then tune the motion.', description: 'Group animation uses position, scale and rotation tracks. Select keys and transitions separately, and continue editing expressions or drawn curves.', link: '/guide/animation' }
    ],
    uvLabel: 'Keep a record of UV revisions', uvTitle: 'Old textures. New layout.', uvText: 'A batch UV rearrangement creates a .cbuv mapping file. Load multiple texture sets into the toolbox and reuse that mapping to move their pixels.', uvAlt: 'Comparing the old and new layouts in the batch UV remapping tool', uvLink: 'Read about UV remapping (中文)',
    curveLabel: 'The space between keys is editable', curveTitle: 'Give transitions their own place.', curveText: 'Select the line between two keys. Built-in easing, custom functions, Bézier handles and control-point curves describe how motion passes between them.', curveAlt: 'A custom animation function and its three-axis motion preview', curveLink: 'Explore animation curves (中文)',
    formatLabel: 'A workspace for Minecraft', formatTitle: 'Choose the format. Then start creating.', formatText: 'Java blocks and items, Bedrock entities and blocks, Java modded entities and skins each have their own UV, rotation and export rules.',
    formats: ['Java Blocks / Items', 'Bedrock Entities · GeckoLib export option', 'Bedrock Blocks', 'Java Modded Entities', 'Minecraft Skins'], formatLink: 'Check format support and limits',
    startLabel: 'Try it for yourself', startTitle: 'Bring a model, or start with your first cube.',
    paths: [
      { title: 'Getting started', text: 'Install the app, choose a format and save your first project.', link: '/en/guide/' },
      { title: 'Have a BBModel? (中文)', text: 'Import it and check its UVs, hierarchy and target format.', link: '/guide/save-export' },
      { title: 'Get the latest Beta', text: 'Installer, checksums and previous release downloads.', link: '/download' }
    ],
    note: 'CubeBricks is an independent project in active development, with extensive AI-assisted programming. Generic mesh editing, bone binding, sound and animation controllers are still unfinished. ', aboutLink: 'About the project and its current limits'
  }
}
