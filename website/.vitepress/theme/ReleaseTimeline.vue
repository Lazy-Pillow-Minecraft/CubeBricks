<script setup lang="ts">
import { useSiteLanguage } from './site-language'
import { updates, changeLabels } from '../../data/updates'
const { english, siteLink } = useSiteLanguage()
const text = (item: { zh: string; en: string }) => item[english.value ? 'en' : 'zh']
const dateText = (date?: string) => date
  ? new Intl.DateTimeFormat(english.value ? 'en-US' : 'zh-CN', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`))
  : english.value ? 'Earlier release' : '早期版本'
const sourceUrl = (source: string) => `https://github.com/Lazy-Pillow-Minecraft/CubeBricks/blob/master/${source}`
</script>

<template>
  <div class="release-timeline" :class="{ 'is-english': english }">
    <div class="change-legend" :aria-label="english ? 'Change categories' : '更新条目类型'">
      <span v-for="(label, kind) in changeLabels" :key="kind" class="change-label" :data-kind="kind">{{ text(label) }}</span>
    </div>
    <div class="release-list">
      <article v-for="update in updates" :key="update.id" :id="update.id" class="release-card" :aria-labelledby="`${update.id}-heading`">
        <header>
          <div class="release-heading"><div class="release-meta"><span>{{ update.version }}</span><time v-if="update.date" :datetime="update.date">{{ dateText(update.date) }}</time><span v-else>{{ dateText() }}</span></div><h2 :id="`${update.id}-heading`">{{ text(update.title) }}</h2></div>
          <a class="full-notes" :href="sourceUrl(english && update.sourceEn ? update.sourceEn : update.source)">{{ english ? `Full notes${update.sourceEn ? '' : ' (中文)'}` : '完整日志' }}</a>
        </header>
        <ul class="change-list"><li v-for="(change, index) in update.changes" :key="index"><span class="change-label" :data-kind="change.kind">{{ text(changeLabels[change.kind]) }}</span><p>{{ text(change) }}</p></li></ul>
      </article>
    </div>
    <p class="history-note">{{ english ? 'These cards summarize the available release notes, with rebuilds listed separately. Older installers and versions without separate notes remain on GitHub.' : '卡片依据现有发布说明整理，同一版本的重新打包单独列出。更早的安装包和没有独立日志的版本可在 GitHub 查看。' }}</p>
    <div class="release-links"><a :href="siteLink('/download')">{{ english ? 'Download the current Beta' : '下载当前 Beta' }}</a><a href="https://github.com/Lazy-Pillow-Minecraft/CubeBricks/releases">{{ english ? 'All release files' : '全部发行文件' }}</a></div>
  </div>
</template>

<style scoped>
.change-legend { display: flex; flex-wrap: wrap; gap: 8px; margin: 25px 0; }
.release-list { display: flex; flex-direction: column; gap: 20px; }
.release-card { scroll-margin-top: 90px; padding: 25px 28px; border: 1px solid var(--vp-c-divider); background: var(--vp-c-bg-soft); border-radius: 15px; }
.release-card header { display: flex; justify-content: space-between; align-items: start; gap: 20px; padding-bottom: 18px; margin-bottom: 18px; border-bottom: 1px solid var(--vp-c-divider); }
.release-card h2 { margin: 10px 0 0; padding: 0; border: 0; font-size: 22px; line-height: 1.45; letter-spacing: -.3px; }
.release-meta { display: flex; flex-wrap: wrap; gap: 5px 16px; align-items: baseline; font-size: 14px; color: var(--vp-c-text-2); }
.release-meta > span:first-child { font-size: 17px; font-weight: 650; color: var(--vp-c-brand-1); }
.full-notes { flex-shrink: 0; font-size: 14px; padding-top: 2px; }
.change-list { list-style: none; margin: 0; padding: 0; }
.change-list li { display: grid; grid-template-columns: 46px minmax(0, 1fr); align-items: baseline; gap: 13px; margin: 0 0 14px; padding: 0; }
.change-list li:last-child { margin-bottom: 0; }
.change-list p { margin: 0; font-size: 15px; line-height: 1.85; color: var(--vp-c-text-1); }
.change-label { display: inline-flex; align-items: center; justify-content: center; justify-self: start; min-width: 42px; padding: 3px 8px; line-height: 1.55; border-radius: 5px; color: #fff; font-size: 13px; font-weight: 600; white-space: nowrap; }
.change-label[data-kind="added"] { background: #247647; }
.change-label[data-kind="removed"] { background: #b13b45; }
.change-label[data-kind="changed"] { background: #2d60b6; }
.change-label[data-kind="fixed"] { background: #7950ae; }
.change-label[data-kind="improved"] { background: #88601b; }
.is-english .change-list li { grid-template-columns: 82px minmax(0, 1fr); }
.history-note { margin-top: 28px; font-size: 14px; color: var(--vp-c-text-2); line-height: 1.8; }
.release-links { display: flex; flex-wrap: wrap; gap: 12px 26px; margin-top: 16px; font-size: 15px; }
a:focus-visible { outline: 2px solid var(--vp-c-brand-1); outline-offset: 4px; }
@media(max-width: 640px) { .release-card { padding: 20px 18px; } .release-card header { gap: 12px; flex-wrap: wrap; } .release-card h2 { font-size: 20px; } .change-list li { gap: 9px; } .is-english .change-list li { grid-template-columns: 72px minmax(0, 1fr); } .change-list p { font-size: 14px; } }
</style>
