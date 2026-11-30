<script setup lang="ts">
import { ref, watch, nextTick, onMounted, onBeforeUnmount } from 'vue'
import { withBase, useData } from 'vitepress'

const progress = ref(1)
const { lang } = useData()
let home: HTMLElement | null = null
let compactHeight = 450
let expandedHeight = 820
let timer: ReturnType<typeof setTimeout> | undefined
let disposed = false
let interacted = false
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const renderSize = () => {
  if (!home) return
  const amount = progress.value
  home.style.setProperty('--cb-hero-height', `${compactHeight + (expandedHeight - compactHeight) * amount}px`)
  home.style.setProperty('--cb-banner-height', `${compactHeight / 2 + (expandedHeight - compactHeight / 2) * amount}px`)
  home.style.setProperty('--cb-banner-progress', String(amount))
}
const measure = () => {
  if (!home) return
  home.classList.remove('cb-hero-ready')
  const hero = home.querySelector('.VPHomeHero')
  compactHeight = (hero?.getBoundingClientRect().height || 426) + 24
  const available = innerHeight - Math.max(0, home.getBoundingClientRect().top)
  expandedHeight = Math.max(compactHeight + 80, Math.min(available, Math.max(compactHeight + 120, innerWidth * 1319 / 2122)))
  home.classList.add('cb-hero-ready')
  renderSize()
}
const wheel = (event: WheelEvent) => {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)
    || window.scrollY > 2 || (event.target instanceof Element && event.target.closest('input,textarea,select,[role="dialog"]'))) return
  const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? innerHeight : 1)
  if (!delta || (delta > 0 && progress.value <= 0)) return
  event.preventDefault()
  interacted = true
  clearTimeout(timer)
  progress.value = Math.max(0, Math.min(1, progress.value - delta / 240))
  renderSize()
}
watch(lang, async () => { await nextTick(); measure() })
onMounted(() => {
  home = document.querySelector('.VPHome')
  if (reducedMotion()) progress.value = 0
  measure()
  window.addEventListener('resize', measure)
  window.addEventListener('wheel', wheel, { passive: false })
  const image = new Image()
  image.src = withBase('/hero-banner.png')
  image.decode().catch(() => {}).then(() => {
    if (!disposed && !interacted && !reducedMotion()) timer = setTimeout(() => { progress.value = 0; renderSize() }, 2000)
  })
})
onBeforeUnmount(() => {
  disposed = true
  clearTimeout(timer)
  window.removeEventListener('resize', measure)
  window.removeEventListener('wheel', wheel)
})
</script>

<template>
  <div class="cb-home-banner" aria-hidden="true">
    <div class="cb-home-banner-image" :style="{ backgroundImage: `url('${withBase('/hero-banner.png')}')` }" />
  </div>
</template>
