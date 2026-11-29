<script setup lang="ts">
import DefaultTheme from 'vitepress/theme'
import HomeBanner from './HomeBanner.vue'
</script>

<template>
  <DefaultTheme.Layout>
    <template #home-hero-before><HomeBanner /></template>
  </DefaultTheme.Layout>
</template>
