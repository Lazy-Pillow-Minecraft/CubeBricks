import { computed } from 'vue'
import { useData, withBase } from 'vitepress'

const translatedPages = new Set(['/', '/features', '/workflow', '/download', '/changelog', '/about'])

export function useSiteLanguage() {
  const { lang } = useData()
  const english = computed(() => lang.value.startsWith('en'))
  // Illustrated guides still use their original Chinese URLs. Only prefix
  // pages that have an English counterpart, so links never imply a translation.
  const siteLink = (path: string) => withBase(english.value && translatedPages.has(path) ? `/en${path}` : path)
  return { english, siteLink }
}
