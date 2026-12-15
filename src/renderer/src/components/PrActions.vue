<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { PR_COMMENT_MAX, type MergeMethod, type PrDetail } from '../../../shared/api'
import { MERGE_LABELS, approveBlocker, mergeBlocker } from '../../../shared/prActions'
import { errorMessage } from '../util'

// Approve and Merge: the two buttons that change a pull request on GitHub. Neither does anything without the
// confirmation dialog, and both act on the commit that was on screen when that dialog opened.
const props = defineProps<{ pr: PrDetail; me: string | null; refreshing: boolean }>()
/** `acted` fires after every attempt, also a failed one: the PR may have changed. `notice` says what succeeded. */
const emit = defineEmits<{ (e: 'acted', notice: string): void; (e: 'checkout', notice: string): void }>()

interface Pending {
  kind: 'approve' | 'merge'
  number: number
  title: string
  headRefName: string
  headRefOid: string
  baseRefName: string
}

const pending = ref<Pending | null>(null)
const method = ref<MergeMethod | null>(null)
const comment = ref('')
const busy = ref(false)
const error = ref('')
const checkoutError = ref('')
const commentEl = ref<HTMLTextAreaElement>()
const cancelEl = ref<HTMLButtonElement>()

const approveReason = computed(() => approveBlocker(props.pr, props.me))
const mergeReason = computed(() => mergeBlocker(props.pr))

async function checkout(): Promise<void> {
  if (busy.value || props.refreshing) return
  busy.value = true
  checkoutError.value = ''
  let notice = ''
  try {
    const status = await window.api.gitStatus()
    if (status.files.length && !window.confirm(
      `You have ${status.files.length} uncommitted change(s).\n\nGit will carry them over to the PR branch, or refuse if they conflict. Switch anyway?`
    )) return
    await window.api.ghPrCheckoutInVsCode(props.pr.number)
    notice = `Checked out #${props.pr.number} and opened it in VS Code Insiders.`
  } catch (e) {
    checkoutError.value = errorMessage(e)
  } finally {
    busy.value = false
    emit('checkout', notice)
  }
}

// The PR can be refreshed behind an open dialog: what it names must still be true.
const stale = computed(() => {
  const p = pending.value
  if (!p) return ''
  if (props.pr.headRefOid !== p.headRefOid) return 'The pull request has new commits. Close this, review them, and start again.'
  if (props.pr.baseRefName !== p.baseRefName) return 'The base branch changed. Close this and check the pull request again.'
  return (p.kind === 'merge' ? mergeReason.value : approveReason.value) ?? ''
})
const canConfirm = computed(
  () => !!pending.value && !busy.value && !props.refreshing && !stale.value && (pending.value.kind === 'approve' || !!method.value)
)

function open(kind: Pending['kind']): void {
  const { number, title, headRefName, headRefOid, baseRefName, mergeSettings } = props.pr
  pending.value = { kind, number, title, headRefName, headRefOid, baseRefName }
  const keep = method.value && mergeSettings.methods.includes(method.value)
  if (!keep) method.value = mergeSettings.defaultMethod
  error.value = ''
  // Merge starts on Cancel, so that Enter alone never merges.
  void nextTick(() => (kind === 'approve' ? commentEl.value : cancelEl.value)?.focus())
}

function close(): void {
  if (!busy.value) pending.value = null
}

async function confirm(): Promise<void> {
  const p = pending.value
  if (!p || !canConfirm.value) return
  busy.value = true
  error.value = ''
  const { number, headRefOid, baseRefName } = p
  let notice = ''
  try {
    if (p.kind === 'approve') {
      await window.api.ghPrApprove({ number, headRefOid, comment: comment.value })
      notice = `You approved #${number} at ${headRefOid.slice(0, 8)}.`
      comment.value = ''
    } else {
      await window.api.ghPrMerge({ number, headRefOid, baseRefName, method: method.value! })
      notice = `Merged #${number} into ${baseRefName}.`
    }
    pending.value = null
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    busy.value = false
    emit('acted', notice)
  }
}

function onKey(ev: KeyboardEvent): void {
  if (ev.key === 'Escape') close()
  else if (ev.key === 'Enter' && ev.ctrlKey && pending.value?.kind === 'approve') void confirm()
}
</script>

<template>
  <div v-if="pr.state === 'OPEN'" class="pra">
    <div class="pra-buttons">
      <button :disabled="busy || refreshing" title="Check out this PR in the current workspace and open it in VS Code Insiders" @click="checkout">
        {{ busy && !pending ? 'Checking out...' : 'Check out in VS Code Insiders' }}
      </button>
      <button :disabled="!!approveReason || busy || refreshing" :title="approveReason ?? 'Approve this pull request, with or without a comment'" @click="open('approve')">
        Approve...
      </button>
      <button class="primary" :disabled="!!mergeReason || busy || refreshing" :title="mergeReason ?? `Merge into ${pr.baseRefName}`" @click="open('merge')">
        Merge...
      </button>
    </div>
    <div v-if="checkoutError" class="error pra-reason" role="alert">{{ checkoutError }}</div>
    <div v-if="approveReason" class="dim pra-reason"><strong>Cannot approve:</strong> {{ approveReason }}</div>
    <div v-if="mergeReason" class="dim pra-reason"><strong>Cannot merge:</strong> {{ mergeReason }}</div>
    <div v-else-if="pr.mergeStateStatus === 'UNSTABLE'" class="warn pra-reason">Ready to merge, but not every check has passed (none of those is required).</div>
  </div>

  <div v-if="pending" class="pra-backdrop" @mousedown.self="close" @keydown="onKey">
    <div class="pra-dialog" role="dialog" aria-modal="true" :aria-label="pending.kind === 'merge' ? 'Merge pull request' : 'Approve pull request'">
      <h3>{{ pending.kind === 'merge' ? 'Merge' : 'Approve' }} pull request #{{ pending.number }}?</h3>
      <div class="pra-title">{{ pending.title }}</div>

      <template v-if="pending.kind === 'approve'">
        <div>Your approval is for commit <code>{{ pending.headRefOid.slice(0, 8) }}</code>.</div>
        <label class="pra-field">
          Comment (optional)
          <textarea ref="commentEl" v-model="comment" rows="6" :maxlength="PR_COMMENT_MAX" :disabled="busy"></textarea>
        </label>
        <div class="dim pra-note">Posted on GitHub with your gh login. Ctrl+Enter approves.</div>
      </template>

      <template v-else>
        <div>
          <code>{{ pending.headRefName }}</code> (commit <code>{{ pending.headRefOid.slice(0, 8) }}</code>) goes into
          <code>{{ pending.baseRefName }}</code>.
        </div>
        <fieldset class="pra-methods" :disabled="busy">
          <legend>Merge method</legend>
          <label v-for="m in pr.mergeSettings.methods" :key="m"><input v-model="method" type="radio" :value="m" /> {{ MERGE_LABELS[m] }}</label>
        </fieldset>
        <div v-if="method" class="pra-summary">
          <strong>{{ MERGE_LABELS[method] }}</strong>: #{{ pending.number }} into <code>{{ pending.baseRefName }}</code>. This cannot be undone from the app.
        </div>
        <div class="dim pra-note">
          {{
            pr.mergeSettings.deleteBranchOnMerge
              ? 'This repository is set to delete the head branch after a merge, so GitHub will do that.'
              : 'The app does not delete any branch.'
          }}
        </div>
      </template>

      <div v-if="stale && !busy" class="warn">{{ stale }}</div>
      <div v-if="error" class="error pra-error">{{ error }}</div>
      <div class="pra-actions">
        <button ref="cancelEl" class="ghost" :disabled="busy" @click="close">Cancel</button>
        <button class="primary" :disabled="!canConfirm" @click="confirm">
          <template v-if="pending.kind === 'approve'">{{ busy ? 'Approving...' : 'Approve' }}</template>
          <template v-else>{{ busy ? 'Merging...' : method ? MERGE_LABELS[method] : 'Merge' }}</template>
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.pra {
  margin-top: 10px;
}
.pra-buttons {
  display: flex;
  gap: 8px;
}
.pra-reason {
  margin-top: 4px;
  font-size: 12px;
}
.pra-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
}
.pra-dialog {
  width: 520px;
  max-width: 92vw;
  max-height: 92vh;
  overflow: auto;
  background: var(--bg-alt);
  border: 1px solid var(--border-strong);
  border-radius: 8px;
  padding: 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.pra-dialog h3 {
  /* The PR page styles its own h3 headings; this one is a dialog title. */
  margin: 0;
  padding: 0;
  border: 0;
  font-size: 15px;
  text-transform: none;
  letter-spacing: normal;
  color: var(--fg);
}
.pra-title {
  font-weight: 600;
  overflow-wrap: anywhere;
}
.pra-field {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 4px;
}
.pra-field textarea {
  background: var(--bg);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius);
  padding: 5px 8px;
  outline: none;
  font: inherit;
  color: inherit;
  resize: vertical;
}
.pra-field textarea:focus {
  border-color: var(--accent);
}
.pra-methods {
  border: 1px solid var(--border-strong);
  border-radius: var(--radius);
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
}
.pra-note {
  font-size: 12px;
}
.pra-error {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.pra-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
