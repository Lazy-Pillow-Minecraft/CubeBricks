<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { withBase } from 'vitepress'
import { useSiteLanguage } from './site-language'

const { english } = useSiteLanguage()
const qrDialog = ref<HTMLDialogElement | null>(null)
const copy = computed(() => english.value ? {
  heading: 'Find me & join the community',
  github: 'Projects & source code', bilibili: 'Videos & updates', discord: 'Join the server',
  qq: 'QQ group', qr: 'Scan to join · 1130222160', close: 'Close',
  qrAlt: 'CubeBricks QQ group invitation QR code, group number 1130222160'
} : {
  heading: '关注与交流',
  github: '项目与源代码', bilibili: '咕咕咕的屑枕头', discord: '加入交流服务器',
  qq: 'QQ群', qr: '扫码加入 · 1130222160', close: '关闭',
  qrAlt: 'CubeBricks 交流群二维码，群号 1130222160'
})
const links = computed(() => [
  { id: 'github', icon: 'github.svg', name: 'GitHub', detail: copy.value.github, href: 'https://github.com/Lazy-Pillow-Minecraft' },
  { id: 'bilibili', icon: 'bilibili.ico', name: english.value ? 'Bilibili' : 'B站', detail: copy.value.bilibili, href: 'https://space.bilibili.com/543764721' },
  { id: 'discord', icon: 'discord.svg', name: 'Discord', detail: copy.value.discord, href: 'https://discord.gg/DBF3dHgz8e' }
])
const closeQr = () => qrDialog.value?.close()
onBeforeUnmount(closeQr)
</script>

<template>
  <section class="community-section" aria-labelledby="community-heading">
    <h2 id="community-heading">{{ copy.heading }}</h2>
    <div class="community-cards">
      <a v-for="link in links" :key="link.id" class="community-card" :data-community="link.id"
        :href="link.href" target="_blank" rel="noopener noreferrer">
        <img :src="withBase(`/community/${link.icon}`)" width="28" height="28" alt="" />
        <span class="community-copy"><strong>{{ link.name }}</strong><span>{{ link.detail }}</span></span>
      </a>
      <button class="community-card" data-community="qq" type="button" aria-haspopup="dialog"
        @click="qrDialog?.showModal()">
        <img :src="withBase('/community/qq.png')" width="28" height="28" alt="" />
        <span class="community-copy"><strong>{{ copy.qq }}</strong><span>1130222160</span></span>
      </button>
    </div>
    <ClientOnly><Teleport to="body">
      <dialog ref="qrDialog" class="community-qr-dialog" aria-labelledby="qq-dialog-title"
        @click="event => { if (event.target === event.currentTarget) closeQr() }">
        <div class="qr-heading">
          <div><h2 id="qq-dialog-title">{{ copy.qq }}</h2><p>{{ copy.qr }}</p></div>
          <button type="button" :aria-label="copy.close" autofocus @click="closeQr">×</button>
        </div>
        <img class="qq-code" :src="withBase('/community/qq-group.png')" :alt="copy.qrAlt" />
      </dialog>
    </Teleport></ClientOnly>
  </section>
</template>

<style scoped>
.community-section { padding: 48px 0 12px; }
.community-section > h2 { margin: 0 0 22px; border: 0; padding: 0; font-size: 24px; font-weight: 600; color: var(--vp-c-text-1); }
.community-cards { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px; }
.community-card { display: flex; align-items: center; gap: 14px; min-width: 0; padding: 22px 20px; border-radius: 12px; background: var(--vp-c-bg-soft); color: var(--vp-c-text-1); text-align: left; text-decoration: none; cursor: pointer; transition: background .2s, box-shadow .2s; }
.community-card:hover { background: var(--vp-c-brand-soft); box-shadow: inset 0 0 0 1px var(--vp-c-brand-2); }
.community-card:focus-visible, .qr-heading button:focus-visible { outline: 2px solid var(--vp-c-brand-1); outline-offset: 4px; }
.community-card > img { width: 28px; height: 28px; flex-shrink: 0; object-fit: contain; }
.community-card[data-community="github"] > img { filter: brightness(0); }
:global(.dark) .community-card[data-community="github"] > img { filter: brightness(0) invert(1); }
.community-copy { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.community-copy strong { font-size: 16px; font-weight: 600; line-height: 1.4; }
.community-copy > span { color: var(--vp-c-text-2); font-size: 14px; font-weight: 400; line-height: 1.5; }
.community-qr-dialog { width: min(420px, calc(100vw - 32px)); max-height: calc(100dvh - 32px); margin: auto; padding: 20px; border: 1px solid var(--vp-c-divider); border-radius: 16px; background: var(--vp-c-bg); color: var(--vp-c-text-1); box-shadow: 0 20px 80px #0006; }
.community-qr-dialog::backdrop { background: #100b18b8; backdrop-filter: blur(5px); }
.qr-heading { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; margin-bottom: 16px; }
.qr-heading h2 { margin: 0; font-size: 20px; font-weight: 600; }
.qr-heading p { margin: 5px 0 0; font-size: 14px; color: var(--vp-c-text-2); }
.qr-heading button { flex-shrink: 0; display: grid; place-items: center; width: 32px; height: 32px; border-radius: 6px; color: var(--vp-c-text-2); background: var(--vp-c-bg-soft); font-size: 24px; cursor: pointer; }
.qr-heading button:hover { color: var(--vp-c-text-1); background: var(--vp-c-brand-soft); }
.qq-code { display: block; width: 100%; max-height: calc(100dvh - 156px); object-fit: contain; border-radius: 10px; }
@media (max-width: 900px) { .community-cards { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 400px) { .community-cards { grid-template-columns: 1fr; gap: 12px; } }
@media (prefers-reduced-motion: reduce) { .community-card { transition: none; } }
</style>
