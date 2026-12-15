import { ref, watch } from 'vue'

const KEY = 'wordWrap'

export const wordWrap = ref(localStorage.getItem(KEY) === 'true')

let applyingRemoteUpdate = false

watch(wordWrap, (value) => {
  if (!applyingRemoteUpdate) localStorage.setItem(KEY, String(value))
}, { flush: 'sync' })

window.addEventListener('storage', (event) => {
  if (event.key === KEY) {
    applyingRemoteUpdate = true
    try {
      wordWrap.value = event.newValue === 'true'
    } finally {
      applyingRemoteUpdate = false
    }
  }
})
