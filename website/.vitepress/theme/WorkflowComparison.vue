<script setup lang="ts">
import { ref, computed } from 'vue'
import { withBase } from 'vitepress'
import Screenshot from './Screenshot.vue'
import { useSiteLanguage } from './site-language'
import { englishScenarios } from './workflow-copy'

defineProps<{ compact?: boolean }>()
const selected = ref(0)
const { english } = useSiteLanguage()
const chineseScenarios = [
  {
    label: '重复结构', question: '做出一侧，再反复调整整个结构。',
    bb: ['建立方块和组，确定枢轴。', '使用复制、翻转或镜像建模组织对称部分。', '根据所用工具继续调整元素，完成最终几何。'],
    cb: ['先做一份源结构，把它放进组。', '挂上 XYZ、径向或曼陀罗修改器，用内嵌轴点控制分布。', '继续改源结构；保留派生关系，需要实体化时再烘焙。'],
    focus: '在 CB 中，重复关系本身是项目的一部分。可以叠加修改器，也可以先移动对称中心，再决定是否烘焙。',
    image: '/screenshots/modifier-moved.png', alt: '移动内嵌对称轴点后，派生结构随之变化',
    link: '/guide/modifiers', action: '跟着图解试一次'
  },
  {
    label: 'UV 改版', question: 'UV 重新排了，一组旧贴图怎么跟着迁移？',
    bb: ['在 UV 面板选择面或 UV 岛。', '调整 UV 布局，检查贴图与模型的对应。', '具体像素迁移方式由所用操作和插件决定。'],
    cb: ['在项目里执行模板生成等批量 UV 重排。', '项目保存旧、新 UV 对照为 .cbuv，历史节点同时标记。', '在工具箱放入 .cbuv 和多组贴图，预览布局差异后批量重排。'],
    focus: 'CB 把一次 UV 改版保存为可重复使用的映射文件。多张旧贴图可以沿用同一份对照，不必逐张重新描述映射。',
    image: '/screenshots/uv-remap.png', alt: 'UV 批量重排工具中的旧、新布局对比',
    link: '/reference/uv-remap', action: '查看 .cbuv 的使用方法'
  },
  {
    label: '动画过渡', question: '关键姿态确定了，再细调两帧之间怎么运动。',
    bb: ['选择骨骼通道上的关键帧。', '设置插值，或用 Graph Editor、表达式调整运动。', '按项目格式导出动画。'],
    cb: ['建立组的移动、缩放或旋转关键帧。', '直接选中两帧之间的连线，单独编辑这段过渡。', '选择内置缓动、函数、贝塞尔或控制点曲线，再检查目标格式的导出结果。'],
    focus: '帧保存姿态，连线保存过渡。基岩曲线可以对照彩色原曲线与灰色拟合结果，必要时预览实际导出的 Molang。',
    image: '/screenshots/curve-bezier.png', alt: '贝塞尔过渡、控制手柄和傅里叶拟合参数',
    link: '/guide/curves', action: '了解帧间线与曲线'
  }
]
const scenarios = computed(() => english.value ? englishScenarios : chineseScenarios)
const scenario = computed(() => scenarios.value[selected.value])
const change = (event: KeyboardEvent) => {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
  event.preventDefault()
  selected.value = event.key === 'Home' ? 0 : event.key === 'End' ? scenarios.value.length - 1
    : (selected.value + (event.key === 'ArrowRight' ? 1 : -1) + scenarios.value.length) % scenarios.value.length
  ;(event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('[role="tab"]')[selected.value]?.focus()
}
</script>

<template>
  <div class="workflow-comparison" :class="{ compact }">
    <div class="scenario-tabs" role="tablist" :aria-label="english ? 'Choose a workflow scenario' : '选择制作情景'" @keydown="change">
      <button v-for="(item, index) in scenarios" :key="item.label" type="button" role="tab"
        :id="`scenario-tab-${index}`" :aria-selected="selected === index" :tabindex="selected === index ? 0 : -1"
        aria-controls="scenario-panel" @click="selected = index">{{ item.label }}</button>
    </div>
    <div id="scenario-panel" role="tabpanel" :aria-labelledby="`scenario-tab-${selected}`" class="scenario-body">
      <h3>{{ scenario.question }}</h3>
      <div class="workflow-columns">
        <div class="workflow-column bb-flow">
          <div class="flow-heading"><span class="flow-short">BB</span><strong>Blockbench</strong><span>{{ english ? 'A common workflow' : '常见操作路径' }}</span></div>
          <ol><li v-for="step in scenario.bb" :key="step">{{ step }}</li></ol>
        </div>
        <div class="workflow-column cb-flow">
          <div class="flow-heading"><span class="flow-short">CB</span><strong>CubeBricks</strong><span>{{ english ? 'How CB organizes the task' : '本项目的组织方式' }}</span></div>
          <ol><li v-for="step in scenario.cb" :key="step">{{ step }}</li></ol>
        </div>
      </div>
      <p class="workflow-takeaway">{{ scenario.focus }}</p>
      <Screenshot v-if="!compact" :key="selected" :src="scenario.image" :alt="scenario.alt" />
      <a class="workflow-link" :href="withBase(scenario.link)">{{ scenario.action }}</a>
    </div>
    <p class="comparison-context">{{ english ? 'These examples compare workflows, not exclusive features. BB also supports painting, mirror modeling, curves and expressions; plugins can change the exact steps.' : '比较的是这些情景下的操作路径。BB 同样具备绘画、镜像建模、曲线与表达式，插件也会改变具体流程。' }}</p>
  </div>
</template>

<style scoped>
.workflow-comparison { margin: 28px 0; }
.scenario-tabs { display: flex; flex-wrap: wrap; gap: 6px; padding: 5px; width: fit-content; background: var(--vp-c-bg-alt); border-radius: 12px; }
.scenario-tabs button { padding: 10px 20px; border-radius: 8px; font-size: 15px; color: var(--vp-c-text-2); transition: background .2s, color .2s; }
.scenario-tabs button[aria-selected="true"] { background: var(--vp-c-brand-soft); color: var(--vp-c-brand-1); box-shadow: 0 0 0 1px var(--vp-c-brand-2) inset; }
button:focus-visible, a:focus-visible { outline: 2px solid var(--vp-c-brand-1); outline-offset: 4px; }
.scenario-body h3 { margin: 25px 0 20px; font-size: 22px; line-height: 1.5; letter-spacing: -.4px; }
.workflow-columns { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; }
.workflow-column { padding: 24px; border-radius: 14px; background: var(--vp-c-bg-soft); }
.cb-flow { background: color-mix(in srgb, var(--vp-c-brand-soft) 65%, var(--vp-c-bg-soft)); border-top: 3px solid var(--vp-c-brand-2); }
.bb-flow { border-top: 3px solid var(--vp-c-divider); }
.flow-heading { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.flow-heading strong { font-size: 17px; }
.flow-heading > span:last-child { font-size: 13px; color: var(--vp-c-text-2); }
.flow-short { padding: 3px 7px; border-radius: 5px; background: var(--vp-c-bg); color: var(--vp-c-text-2); font-size: 12px; font-weight: 700; }
.cb-flow .flow-short { color: var(--vp-c-brand-1); }
.workflow-column ol { list-style: none; counter-reset: flow; padding: 0; margin: 24px 0 0; }
.workflow-column li { position: relative; min-height: 49px; margin: 0; padding: 0 0 19px 32px; color: var(--vp-c-text-2); font-size: 15px; line-height: 1.75; counter-increment: flow; }
.workflow-column li:last-child { padding-bottom: 0; }
.workflow-column li::before { content: counter(flow); position: absolute; left: 0; top: 1px; width: 21px; line-height: 21px; border-radius: 50%; text-align: center; font-size: 12px; color: var(--vp-c-brand-1); background: var(--vp-c-bg); z-index: 1; }
.workflow-column li:not(:last-child)::after { content: ''; position: absolute; width: 1px; left: 10px; top: 22px; bottom: 0; background: var(--vp-c-divider); }
.workflow-takeaway { padding: 17px 20px; margin: 18px 0 14px; border-left: 3px solid var(--vp-c-brand-2); font-size: 16px; line-height: 1.8; color: var(--vp-c-text-1); }
.workflow-link { display: inline-block; color: var(--vp-c-brand-1); font-weight: 600; padding: 5px 0; }
.comparison-context { font-size: 14px; color: var(--vp-c-text-2); line-height: 1.8; margin-top: 18px; }
@media (max-width: 640px) { .workflow-columns { grid-template-columns: 1fr; gap: 12px; } .workflow-column { padding: 20px; } .scenario-tabs button { padding: 8px 13px; } }
</style>
