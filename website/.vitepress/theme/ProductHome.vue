<script setup lang="ts">
import { ref, computed } from 'vue'
import { withBase } from 'vitepress'
import Screenshot from './Screenshot.vue'
import WorkflowComparison from './WorkflowComparison.vue'
import CommunityLinks from './CommunityLinks.vue'
import { useSiteLanguage } from './site-language'
import { homeCopy } from './home-copy'
import release from '../../data/release.json'

const mode = ref(0)
const { english, siteLink } = useSiteLanguage()
const copy = computed(() => homeCopy[english.value ? 'en' : 'zh'])
const views = computed(() => copy.value.views)
</script>

<template>
  <div class="cb-product-home">
    <div class="product-meta"><span>{{ release.platform }}</span><span>{{ release.version.replace('-beta', ' Beta') }}</span><a :href="siteLink('/changelog')">{{ copy.update }}</a></div>
    <section class="product-section product-lead">
      <div class="lead-copy">
        <p class="eyebrow">{{ copy.leadLabel }}</p>
        <h2>{{ copy.leadTitle[0] }}<br />{{ copy.leadTitle[1] }}</h2>
        <p>{{ copy.leadText }}</p>
        <a class="product-text-link" :href="withBase('/guide/modifiers')">{{ copy.leadLink }}</a>
      </div>
      <Screenshot src="/screenshots/modifier-mandala.png" :alt="copy.leadAlt" :caption="copy.leadCaption" />
    </section>

    <section class="product-section">
      <div class="section-heading"><div><p class="eyebrow">{{ copy.compareLabel }}</p><h2>{{ copy.compareTitle }}</h2></div><a :href="siteLink('/workflow')">{{ copy.compareLink }}</a></div>
      <p class="section-intro">{{ copy.compareIntro }}</p>
      <WorkflowComparison compact />
    </section>

    <section class="product-section studio-section">
      <div class="section-heading"><div><p class="eyebrow">{{ copy.studioLabel }}</p><h2>{{ copy.studioTitle }}</h2></div></div>
      <div class="studio-tabs" role="tablist" :aria-label="copy.studioAria">
        <button v-for="(view, index) in views" :key="view.name" type="button" role="tab"
          :aria-selected="mode === index" :id="`studio-tab-${index}`" aria-controls="studio-preview" @click="mode = index">{{ view.name }}</button>
      </div>
      <div id="studio-preview" role="tabpanel" :aria-labelledby="`studio-tab-${mode}`">
        <Screenshot :key="mode" :src="views[mode].src" :alt="english ? `CubeBricks ${views[mode].name} workspace` : `CubeBricks ${views[mode].name}工作区`" />
        <div class="studio-copy"><h3>{{ views[mode].title }}</h3><p>{{ views[mode].description }}</p><a :href="withBase(views[mode].link)">{{ copy.studioLink }}</a></div>
      </div>
    </section>

    <section class="product-section product-pair">
      <article><span class="eyebrow">{{ copy.uvLabel }}</span><h2>{{ copy.uvTitle }}</h2><p>{{ copy.uvText }}</p><Screenshot src="/screenshots/uv-remap.png" :alt="copy.uvAlt" /><a :href="withBase('/reference/uv-remap')">{{ copy.uvLink }}</a></article>
      <article><span class="eyebrow">{{ copy.curveLabel }}</span><h2>{{ copy.curveTitle }}</h2><p>{{ copy.curveText }}</p><Screenshot class="curve-preview" src="/screenshots/curve-function.png" :alt="copy.curveAlt" /><a :href="withBase('/guide/curves')">{{ copy.curveLink }}</a></article>
    </section>

    <section class="product-section format-section">
      <div><p class="eyebrow">{{ copy.formatLabel }}</p><h2>{{ copy.formatTitle }}</h2><p>{{ copy.formatText }}</p></div>
      <div class="format-list"><span v-for="format in copy.formats" :key="format">{{ format }}</span><a :href="siteLink('/features')">{{ copy.formatLink }}</a></div>
    </section>

    <section class="product-section getting-started">
      <p class="eyebrow">{{ copy.startLabel }}</p><h2>{{ copy.startTitle }}</h2>
      <div class="start-paths">
        <a v-for="path in copy.paths" :key="path.link" :href="siteLink(path.link)"><strong>{{ path.title }}</strong><span>{{ path.text }}</span></a>
      </div>
      <p class="project-note">{{ copy.note }}<a :href="siteLink('/about')">{{ copy.aboutLink }}</a>{{ english ? '.' : '。' }}</p>
    </section>
    <CommunityLinks />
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
.product-pair :deep(.curve-preview .cb-screenshot-open) { width: fit-content; max-width: 100%; }
.product-pair :deep(.curve-preview .cb-screenshot-open img) { width: auto; height: clamp(240px, 40vh, 360px); max-width: 100%; object-fit: contain; }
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
