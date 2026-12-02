<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { errorMessage } from '../util'
import logo from '../assets/logo.svg'

const recent = ref<string[]>([])
const error = ref('')

onMounted(async () => {
  recent.value = await window.api.recentWorkspaces()
})

async function open(path: string): Promise<void> {
  error.value = ''
  try {
    await window.api.openWorkspace(path)
  } catch (e) {
    error.value = errorMessage(e)
  }
}

async function pick(): Promise<void> {
  const p = await window.api.pickFolder()
  if (p) await open(p)
}
</script>

<template>
  <div class="centered">
    <img :src="logo" alt="" style="width: 96px; height: 96px" />
    <h2 style="margin: 0">Claude Dev Companion</h2>
    <div class="dim">Open a folder as a workspace. Each workspace gets its own window.</div>
    <button class="primary" @click="pick">Open folder...</button>
    <div v-if="error" class="error">{{ error }}</div>
    <div v-if="recent.length" style="width: 520px; max-width: 90%">
      <div class="dim" style="margin-bottom: 4px">Recent</div>
      <div v-for="r in recent" :key="r" class="row" @click="open(r)">
        <span class="grow mono">{{ r }}</span>
      </div>
    </div>
  </div>
</template>
