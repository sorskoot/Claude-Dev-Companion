import { ref, watch } from 'vue'

const KEY = 'wordWrap'

export const wordWrap = ref(localStorage.getItem(KEY) === 'true')

watch(wordWrap, (value) => localStorage.setItem(KEY, String(value)), { flush: 'sync' })

window.addEventListener('storage', (event) => {
  if (event.key === KEY) wordWrap.value = event.newValue === 'true'
})
