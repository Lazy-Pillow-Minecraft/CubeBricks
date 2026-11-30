<script setup lang="ts">
import { ref } from 'vue'
import { withBase } from 'vitepress'
import Screenshot from './Screenshot.vue'
import WorkflowComparison from './WorkflowComparison.vue'

const mode = ref(0)
const views = [
  { name: '建模', src: '/screenshots/modeling.png', title: 'Cube 是起点，关系可以继续保留。',
    description: '组、枢轴、程序化 Shape 与修改器一起组织模型。不同 Minecraft 格式的限制，在编辑时就参与计算。', link: '/guide/modeling' },
  { name: '绘画', src: '/screenshots/painting.png', title: '在表面落笔，在图层里整理。',
    description: '二维贴图与三维表面都能绘画。屏幕空间笔刷、像素变换、项目色卡与绘画对称，围绕当前纹理协作。', link: '/guide/painting' },
  { name: '动画', src: '/screenshots/animation.png', title: '先定姿态，再把过渡调到合适。',
    description: '组动画使用移动、缩放、旋转三条轨道。帧与过渡分别选择，表达式和图形曲线都能继续编辑。', link: '/guide/animation' }
]
</script>

<template>
  <div class="cb-product-home">
    <div class="product-meta"><span>Windows x64</span><span>0.2.4 Beta</span><a :href="withBase('/changelog')">11 月 30 日重新打包 · 查看更新</a></div>
    <section class="product-section product-lead">
      <div class="lead-copy">
        <p class="eyebrow">留住可以继续修改的部分</p>
        <h2>先做一份。<br />变化交给修改器。</h2>
        <p>柱子要围成一圈，零件要沿几个方向重复，或是整个组都要对称。先保留源结构和分布关系，改尺寸、改形状、移动轴点，再看最终结果。</p>
        <a class="product-text-link" :href="withBase('/guide/modifiers')">认识 CB 的修改器</a>
      </div>
      <Screenshot src="/screenshots/modifier-mandala.png" alt="曼陀罗修改器围绕轴点生成重复结构" caption="一份源结构与它的派生结果。配图均为实机截图。" />
    </section>

    <section class="product-section">
      <div class="section-heading"><div><p class="eyebrow">如果你已经用过 Blockbench</p><h2>同一件事，换一种组织方式。</h2></div><a :href="withBase('/workflow')">完整流程对比</a></div>
      <p class="section-intro">选一个实际制作情景，看看差别出现在哪一步。</p>
      <WorkflowComparison compact />
    </section>

    <section class="product-section studio-section">
      <div class="section-heading"><div><p class="eyebrow">一个项目里的三个工作区</p><h2>从形体，到画面，再到运动。</h2></div></div>
      <div class="studio-tabs" role="tablist" aria-label="查看工作区">
        <button v-for="(view, index) in views" :key="view.name" type="button" role="tab"
          :aria-selected="mode === index" :id="`studio-tab-${index}`" aria-controls="studio-preview" @click="mode = index">{{ view.name }}</button>
      </div>
      <div id="studio-preview" role="tabpanel" :aria-labelledby="`studio-tab-${mode}`">
        <Screenshot :key="mode" :src="views[mode].src" :alt="`CubeBricks ${views[mode].name}工作区`" />
        <div class="studio-copy"><h3>{{ views[mode].title }}</h3><p>{{ views[mode].description }}</p><a :href="withBase(views[mode].link)">打开这一部分教程</a></div>
      </div>
    </section>

    <section class="product-section product-pair">
      <article><span class="eyebrow">UV 可以留下改版记录</span><h2>旧贴图，搬到新布局。</h2><p>批量重排生成 .cbuv 对照文件。把多组贴图放进工具箱，使用同一份 UV 映射处理它们。</p><Screenshot src="/screenshots/uv-remap.png" alt="UV 批量重排的布局差异预览" /><a :href="withBase('/reference/uv-remap')">查看 UV 重排</a></article>
      <article><span class="eyebrow">关键帧之间，也有编辑对象</span><h2>让过渡有自己的位置。</h2><p>直接选择帧间线。内置缓动、自定义函数、贝塞尔和控制点曲线，分别描述两帧之间的运动。</p><Screenshot src="/screenshots/curve-function.png" alt="自定义函数曲线及三轴运动预览" /><a :href="withBase('/guide/curves')">查看动画曲线</a></article>
    </section>

    <section class="product-section format-section">
      <div><p class="eyebrow">面向 Minecraft 的工作台</p><h2>选对格式，再开始制作。</h2><p>Java 方块／物品、基岩实体、基岩方块、Java 模组实体和皮肤绘画，各有对应的 UV、旋转与导出规则。</p></div>
      <div class="format-list"><span>Java 方块 / 物品</span><span>基岩版实体 · GeckoLib 导出选项</span><span>基岩版方块</span><span>Java 模组实体</span><span>Minecraft 皮肤</span><a :href="withBase('/features')">查看支持范围与限制</a></div>
    </section>

    <section class="product-section getting-started">
      <p class="eyebrow">接下来，动手试试</p><h2>带着你的模型来，或者从第一个 Cube 开始。</h2>
      <div class="start-paths">
        <a :href="withBase('/guide/first-model')"><strong>第一次使用</strong><span>安装、建立项目、完成一个小模型。</span></a>
        <a :href="withBase('/guide/save-export')"><strong>已有 BBModel</strong><span>导入工程，核对 UV、层级和目标格式。</span></a>
        <a :href="withBase('/download')"><strong>获取最新 Beta</strong><span>安装文件、校验信息和历史发行入口。</span></a>
      </div>
      <p class="project-note">CubeBricks 是持续迭代的独立项目，开发中大量使用 AI 辅助编程。通用网格、Bone 绑定、声音和动画控制器等仍未完成。<a :href="withBase('/about')">了解项目与当前边界</a>。</p>
    </section>
  </div>
</template>

<style scoped>
.cb-product-home { max-width: 1216px; padding: 0 32px 60px; margin: 0 auto; }
.product-meta { display: flex; flex-wrap: wrap; gap: 12px 24px; color: var(--vp-c-text-2); font-size: 14px; padding: 24px 0 6px; }
.product-meta a { margin-left: auto; color: var(--vp-c-brand-1); }
.product-section { padding: 76px 0; border-bottom: 1px solid var(--vp-c-divider); }
.product-section:last-child { border: 0; }
.eyebrow { margin: 0 0 12px; color: var(--vp-c-brand-1); font-size: 14px; font-weight: 600; letter-spacing: .04em; }
h2 { border: 0; padding: 0; margin: 0 0 20px; color: var(--vp-c-text-1); font-size: clamp(25px, 3vw, 38px); line-height: 1.3; letter-spacing: -.8px; font-weight: 650; }
p { color: var(--vp-c-text-2); line-height: 1.9; font-size: 16px; }
a { color: var(--vp-c-brand-1); font-weight: 500; }
a:focus-visible, button:focus-visible { outline: 2px solid var(--vp-c-brand-1); outline-offset: 4px; }
.product-lead { display: grid; grid-template-columns: .72fr 1.28fr; gap: 44px; align-items: center; }
.lead-copy > p:not(.eyebrow) { margin: 0 0 22px; }
.lead-copy h2 { font-size: clamp(32px, 3.5vw, 46px); }
.product-lead :deep(.cb-screenshot) { margin: 0; }
.section-heading { display: flex; align-items: end; gap: 20px; justify-content: space-between; }
.section-heading h2 { margin-bottom: 0; }
.section-heading > a { flex-shrink: 0; padding-bottom: 5px; font-size: 15px; }
.section-intro { margin: 18px 0 0; }
.studio-tabs { display: flex; gap: 24px; margin: 25px 0 10px; border-bottom: 1px solid var(--vp-c-divider); }
.studio-tabs button { padding: 12px 5px; font-size: 16px; color: var(--vp-c-text-2); border-bottom: 2px solid transparent; }
.studio-tabs button[aria-selected="true"] { color: var(--vp-c-brand-1); border-bottom-color: var(--vp-c-brand-1); }
.studio-copy { display: grid; grid-template-columns: 1fr 1fr; gap: 12px 32px; align-items: start; }
.studio-copy h3 { font-size: 23px; line-height: 1.5; font-weight: 600; margin: 0; }
.studio-copy p { margin: 0; }
.studio-copy a { grid-column: 2; }
.product-pair { display: grid; grid-template-columns: 1fr 1fr; gap: 40px; }
.product-pair h2 { font-size: 29px; margin: 12px 0 16px; }
.product-pair :deep(.cb-screenshot) { margin: 22px 0 12px; }
.format-section { display: grid; grid-template-columns: 1fr 1fr; gap: 70px; align-items: center; }
.format-list { display: flex; flex-direction: column; gap: 0; }
.format-list span { padding: 13px 16px; font-size: 16px; border-bottom: 1px solid var(--vp-c-divider); }
.format-list a { margin: 19px 16px 0; }
.getting-started h2 { max-width: 800px; }
.start-paths { display: grid; grid-template-columns: repeat(3,1fr); gap: 18px; margin: 30px 0; }
.start-paths a { background: var(--vp-c-bg-soft); padding: 25px; border-radius: 12px; transition: background .2s; }
.start-paths a:hover { background: var(--vp-c-brand-soft); }
.start-paths strong, .start-paths span { display: block; }
.start-paths strong { margin-bottom: 10px; font-size: 17px; }
.start-paths span { font-weight: 400; color: var(--vp-c-text-2); font-size: 15px; line-height: 1.8; }
.project-note { max-width: 900px; font-size: 14px; }
@media(max-width: 900px) { .product-lead { grid-template-columns: 1fr; gap: 25px; } .lead-copy h2 br { display: none; } .format-section { gap: 30px; } }
@media(max-width: 640px) { .cb-product-home { padding: 0 24px 30px; } .product-section { padding: 46px 0; } .product-meta a { margin-left: 0; } .section-heading { display: block; } .section-heading > a { display: inline-block; margin-top: 15px; } .studio-copy, .product-pair, .format-section, .start-paths { grid-template-columns: 1fr; } .studio-copy a { grid-column: 1; } .product-pair { gap: 40px; } .start-paths { gap: 12px; } }
</style>
