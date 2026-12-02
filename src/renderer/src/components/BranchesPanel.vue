<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import type { Branch, StatusResult } from '../../../shared/api'
import { errorMessage, timeAgo } from '../util'
import Icon from './Icon.vue'
import IconBtn from './IconBtn.vue'

const props = defineProps<{ status: StatusResult | null; refreshToken: number }>()
const emit = defineEmits<{ (e: 'changed'): void; (e: 'worktree', path: string, newWindow: boolean): void; (e: 'cleanup'): void }>()

const branches = ref<Branch[]>([])
const filter = ref('')
const error = ref('')
const busy = ref(false)
const showRemote = ref(false)

async function load(): Promise<void> {
  try {
    branches.value = await window.api.gitBranches()
    error.value = ''
  } catch (e) {
    error.value = errorMessage(e)
  }
}
onMounted(load)
watch(() => props.refreshToken, load)

const visible = computed(() => {
  const q = filter.value.trim().toLowerCase()
  return branches.value.filter((b) => (showRemote.value || !b.isRemote) && (!q || b.name.toLowerCase().includes(q)))
})

async function checkout(b: Branch): Promise<void> {
  const dirty = props.status?.files.length ?? 0
  if (dirty > 0) {
    const ok = window.confirm(
      `You have ${dirty} uncommitted change(s).\n\nGit will carry them over to '${b.name}', or refuse if they conflict. Switch anyway?`
    )
    if (!ok) return
  }
  busy.value = true
  error.value = ''
  try {
    await window.api.gitCheckout(b.name)
    emit('changed')
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    busy.value = false
  }
}

const behind = (b: Branch) => !b.isRemote && /behind/.test(b.track)
const diverged = (b: Branch) => behind(b) && /ahead/.test(b.track)

async function pull(b: Branch): Promise<void> {
  busy.value = true
  error.value = ''
  try {
    await window.api.gitPull(b.name)
    emit('changed')
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    busy.value = false
  }
}

async function fetchAll(): Promise<void> {
  busy.value = true
  error.value = ''
  try {
    await window.api.gitFetch()
    await load()
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="panel">
    <div class="panel-head">
      <input v-model="filter" type="text" placeholder="Filter branches..." />
      <label title="Also list remote branches"><input v-model="showRemote" type="checkbox" /> remote</label>
      <IconBtn icon="fetch" title="Fetch (git fetch --prune)" :disabled="busy" @click="fetchAll" />
      <IconBtn icon="trash" title="Clean up unused branches and worktrees..." :disabled="busy" @click="emit('cleanup')" />
    </div>
    <div v-if="error" class="error">{{ error }}</div>
    <div class="list">
      <div v-if="!visible.length && !error" class="empty">No branches.</div>
      <div v-for="b in visible" :key="(b.isRemote ? 'r:' : 'l:') + b.name" class="row two" :class="{ sel: b.isCurrent }" :title="b.subject">
        <Icon :name="b.isRemote ? 'fetch' : 'branch'" :size="14" :class="b.isCurrent ? 'cur' : 'faint'" style="margin-top: 3px" />
        <span class="grow">
          <span :style="{ fontWeight: b.isCurrent ? 600 : 400 }">{{ b.name }}</span>
          <span v-if="b.track" class="chip" :class="diverged(b) ? 'warn' : behind(b) ? 'ok' : ''">{{ b.track.replace(/[[\]]/g, '') }}</span>
          <span v-if="b.otherWorktree" class="chip" :title="b.otherWorktree">worktree</span>
          <br />
          <span class="dim">{{ timeAgo(b.date) }} &middot; {{ b.subject }}</span>
        </span>
        <span class="actions">
          <button
            v-if="behind(b) && !diverged(b) && !b.otherWorktree"
            class="primary"
            :disabled="busy"
            :title="b.isCurrent ? 'git pull --ff-only' : `Fast-forward ${b.name} to ${b.upstream} without checking it out`"
            @click.stop="pull(b)"
          >
            Pull
          </button>
          <button v-if="b.otherWorktree" class="hover-only primary" title="Change this window to that worktree" @click.stop="emit('worktree', b.otherWorktree, false)">Switch</button>
          <button v-if="b.otherWorktree" class="hover-only" title="Open that worktree in a new window" @click.stop="emit('worktree', b.otherWorktree, true)">New window</button>
          <button v-if="!b.isCurrent && !b.otherWorktree" class="hover-only" :disabled="busy" @click.stop="checkout(b)">Checkout</button>
        </span>
      </div>
    </div>
  </div>
</template>
