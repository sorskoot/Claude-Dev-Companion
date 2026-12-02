<script setup lang="ts">
import { computed } from 'vue'
import { KIND_LABEL, type FileKind, type PrShape } from '../../../shared/prShape'

// The shape of a PR at a glance, from the file list alone: a bar split by kind of file, and a bar per folder.
const props = defineProps<{ shape: PrShape }>()

const COLOR: Record<FileKind, string> = {
  source: '#5aa2ff',
  test: '#b48cf2',
  docs: '#4fc3c9',
  config: '#c9a26b',
  asset: '#e58fb8',
  generated: '#5f6877'
}
const pct = (share: number): string => (share > 0 && share < 0.01 ? '<1%' : `${Math.round(share * 100)}%`)
const files = (n: number): string => `${n} file${n === 1 ? '' : 's'}`
const maxShare = computed(() => Math.max(...props.shape.areas.map((a) => a.share), 0.0001))
</script>

<template>
  <div v-if="shape.files" class="cmap">
    <div class="cmap-bar">
      <span
        v-for="k in shape.kinds"
        :key="k.kind"
        :style="{ flexGrow: k.share, background: COLOR[k.kind] }"
        :title="`${KIND_LABEL[k.kind]}: ${files(k.files)}, ${k.lines} changed lines (${pct(k.share)})`"
      ></span>
    </div>
    <div class="cmap-legend">
      <span v-for="k in shape.kinds" :key="k.kind">
        <i :style="{ background: COLOR[k.kind] }"></i>{{ KIND_LABEL[k.kind] }} {{ pct(k.share) }}
        <span class="dim">{{ files(k.files) }}</span>
      </span>
    </div>
    <div v-if="shape.areas.length > 1" class="cmap-areas">
      <template v-for="a in shape.areas" :key="a.path">
        <span class="mono cmap-path" :title="a.path || 'Repository root'">{{ a.path || '(root)' }}</span>
        <span class="cmap-track" :title="`${files(a.files)}, mostly ${KIND_LABEL[a.kind].toLowerCase()} (${pct(a.share)} of the PR)`">
          <span :style="{ width: `${Math.max(1.5, (a.share / maxShare) * 100)}%`, background: COLOR[a.kind] }"></span>
        </span>
        <span class="cmap-num"><span class="ok">+{{ a.additions }}</span> <span class="bad">-{{ a.deletions }}</span></span>
        <span class="dim cmap-num">{{ files(a.files) }}</span>
      </template>
    </div>
  </div>
</template>
