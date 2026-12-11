import { onMounted, onUnmounted, ref } from 'vue'

export function useMediaQuery(query: string) {
  const matches = ref(false)
  let media: MediaQueryList | undefined
  function update(event: MediaQueryListEvent) {
    matches.value = event.matches
  }
  onMounted(() => {
    media = window.matchMedia(query)
    matches.value = media.matches
    media.addEventListener('change', update)
  })
  onUnmounted(() => media?.removeEventListener('change', update))
  return matches
}
