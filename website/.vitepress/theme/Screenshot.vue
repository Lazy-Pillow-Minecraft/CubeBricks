<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount } from 'vue'
import { withBase } from 'vitepress'
defineProps<{ src: string; alt: string; caption?: string; detail?: boolean }>()
const expanded = ref(false)
const close = (event: KeyboardEvent) => { if (event.key === 'Escape') expanded.value = false }
onMounted(() => window.addEventListener('keydown', close))
onBeforeUnmount(() => window.removeEventListener('keydown', close))
</script>

<template>
  <figure class="cb-screenshot" :class="{ 'cb-screenshot-detail': detail }">
    <button class="cb-screenshot-open" type="button" @click="expanded = true" :aria-label="`放大截图：${alt}`">
      <img :src="withBase(src)" :alt="alt" loading="lazy" width="1600" height="1000" />
    </button>
    <figcaption>{{ caption || alt }}<span>点击放大</span></figcaption>
    <Teleport to="body">
      <div v-if="expanded" class="cb-lightbox" role="dialog" aria-modal="true" :aria-label="alt" @click="expanded = false">
        <button type="button" autofocus class="cb-lightbox-close" @click="expanded = false">关闭 ×</button>
        <img :src="withBase(src)" :alt="alt" @click.stop />
      </div>
    </Teleport>
  </figure>
</template>
