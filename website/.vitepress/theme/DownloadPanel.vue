<script setup lang="ts">
import { ref, computed } from 'vue'
import { withBase } from 'vitepress'
import release from '../../data/release.json'
import { useSiteLanguage } from './site-language'
const { english, siteLink } = useSiteLanguage()
const copyStatus = ref<'idle' | 'copied' | 'manual'>('idle')
const copyMessage = computed(() => ({
  idle: english.value ? 'Copy SHA256' : '复制 SHA256',
  copied: english.value ? 'Copied' : '已复制',
  manual: english.value ? 'Select and copy the checksum below' : '请选中下方校验值复制'
})[copyStatus.value])
const copy = async () => {
  try { await navigator.clipboard.writeText(release.sha256); copyStatus.value = 'copied' }
  catch { copyStatus.value = 'manual' }
}
</script>

<template>
  <div class="download-panel">
    <div class="download-top"><div><p class="download-label">{{ english ? 'Current Beta' : '当前测试版' }}</p><h2>CubeBricks <span>{{ release.version.replace('-beta', ' Beta') }}</span></h2><p>Windows x64 · {{ (release.bytes / 1024 / 1024).toFixed(1) }} MiB · {{ english ? `Rebuilt ${release.date}` : `${release.date} 重新打包` }}</p></div><img :src="withBase('/icon.png')" alt="CubeBricks" width="80" height="80" /></div>
    <a class="download-primary" :href="release.url">{{ english ? 'Download for Windows' : '下载 Windows 安装包' }}</a>
    <div class="download-links"><a :href="release.releaseUrl">{{ english ? 'GitHub release' : 'GitHub 版本页' }}</a><a :href="siteLink('/changelog')">{{ english ? 'What changed' : '本版更新内容' }}</a><a :href="release.checksumUrl">{{ english ? 'Checksum file' : '下载校验文件' }}</a></div>
    <div class="checksum"><div><span>SHA256</span><button type="button" @click="copy">{{ copyMessage }}</button><span class="sr-only" aria-live="polite">{{ copyStatus === 'copied' ? copyMessage : '' }}</span></div><code>{{ release.sha256 }}</code></div>
    <p class="download-filename">{{ release.filename }}</p>
  </div>
</template>

<style scoped>
.download-panel { padding: 30px; border-radius: 16px; background: var(--vp-c-bg-soft); margin: 30px 0; border-top: 3px solid var(--vp-c-brand-2); }
.download-top { display: flex; justify-content: space-between; align-items: center; gap: 18px; }
.download-label { color: var(--vp-c-brand-1); font-weight: 600; margin: 0 0 9px; font-size: 14px; }
.download-top h2 { border: 0; margin: 0; padding: 0; font-size: 28px; line-height: 1.5; }
.download-top h2 span { color: var(--vp-c-brand-1); white-space: nowrap; }
.download-top p:last-child { color: var(--vp-c-text-2); font-size: 14px; margin: 12px 0 0; }
.download-top img { flex-shrink: 0; border-radius: 17px; }
.download-primary { display: inline-flex; align-items: center; justify-content: center; min-height: 46px; background: var(--vp-c-brand-3); color: white; padding: 10px 23px; border-radius: 8px; font-weight: 600; margin: 28px 0 18px; transition: background .2s; }
.download-primary:hover { color: white; background: var(--vp-c-brand-2); }
.download-links { display: flex; gap: 12px 24px; flex-wrap: wrap; font-size: 14px; }
.checksum { margin-top: 26px; padding-top: 20px; border-top: 1px solid var(--vp-c-divider); }
.checksum > div { display: flex; align-items: center; justify-content: space-between; font-size: 13px; color: var(--vp-c-text-2); }
.checksum button { color: var(--vp-c-brand-1); font-size: 14px; }
.checksum code { display: block; padding: 9px 0 0; font-size: 13px; color: var(--vp-c-text-1); overflow-wrap: anywhere; background: transparent; }
.download-filename { color: var(--vp-c-text-2); font-size: 13px; margin: 12px 0 0; overflow-wrap: anywhere; }
a:focus-visible, button:focus-visible { outline: 2px solid var(--vp-c-brand-1); outline-offset: 4px; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
@media(max-width: 640px) { .download-panel { padding: 23px; } .download-top h2 { font-size: 23px; } .download-top img { width: 56px; height: 56px; border-radius: 12px; } .download-primary { width: 100%; } }
</style>
