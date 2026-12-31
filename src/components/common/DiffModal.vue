<script setup lang="ts">
// History diff: side-by-side summaries + unified line diff of the two
// recorded response bodies. Read-only; purely a debugging aid.
import { computed } from 'vue'
import { Modal, Button } from 'ant-design-vue'
import { diffText } from '@/core/diff'
import type { HistoryEntry } from '@/core/types'
import { useI18n } from '@/i18n/useI18n'

const { t } = useI18n()

const props = defineProps<{
  open: boolean
  left: HistoryEntry | null   // earlier (by sentAt)
  right: HistoryEntry | null  // later
}>()

const emit = defineEmits<{
  (e: 'update:open', value: boolean): void
}>()

function close() {
  emit('update:open', false)
}

const diff = computed(() => {
  const a = props.left?.responsePreview ?? ''
  const b = props.right?.responsePreview ?? ''
  if (!props.left || !props.right) return { lines: [], truncated: false }
  return diffText(a, b)
})

const addedCount = computed(() => diff.value.lines.filter(l => l.type === 'add').length)
const removedCount = computed(() => diff.value.lines.filter(l => l.type === 'del').length)

function stamp(entry: HistoryEntry | null): string {
  return entry ? new Date(entry.sentAt).toLocaleString() : ''
}
</script>

<template>
  <Modal
    :open="open"
    :title="t.diffTitle"
    width="min(860px, 94vw)"
    :footer="null"
    @cancel="close"
  >
    <div class="diff-modal">
      <div class="diff-sides">
        <div class="diff-side">
          <div class="diff-side-label">{{ t.diffSideOlder }}</div>
          <template v-if="left">
            <div class="diff-side-line">
              <span class="diff-method">{{ left.method }}</span>
              <span class="diff-url" :title="left.url">{{ left.url }}</span>
            </div>
            <div class="diff-side-meta">{{ left.status }} · {{ left.time }}ms · {{ stamp(left) }}</div>
          </template>
        </div>
        <div class="diff-side">
          <div class="diff-side-label">{{ t.diffSideNewer }}</div>
          <template v-if="right">
            <div class="diff-side-line">
              <span class="diff-method">{{ right.method }}</span>
              <span class="diff-url" :title="right.url">{{ right.url }}</span>
            </div>
            <div class="diff-side-meta">{{ right.status }} · {{ right.time }}ms · {{ stamp(right) }}</div>
          </template>
        </div>
      </div>

      <div v-if="!left?.responsePreview || !right?.responsePreview" class="diff-hint">
        {{ t.diffNoPreview }}
      </div>
      <template v-else>
        <div class="diff-stats">
          <span class="diff-stat-add">+{{ addedCount }}</span>
          <span class="diff-stat-del">-{{ removedCount }}</span>
          <span v-if="diff.truncated" class="diff-truncated">{{ t.diffTruncated }}</span>
        </div>
        <div class="diff-body">
          <div
            v-for="(line, i) in diff.lines"
            :key="i"
            class="diff-line"
            :class="'diff-' + line.type"
          >
            <span class="diff-sign">{{ line.type === 'add' ? '+' : line.type === 'del' ? '-' : ' ' }}</span>
            <span class="diff-text">{{ line.text }}</span>
          </div>
        </div>
      </template>

      <div class="diff-footer">
        <Button size="small" @click="close">{{ t.close }}</Button>
      </div>
    </div>
  </Modal>
</template>

<style scoped>
.diff-modal {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.diff-sides {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}
.diff-side {
  border: 1px solid var(--border-base);
  border-radius: 6px;
  padding: 8px 10px;
  min-width: 0;
}
.diff-side-label {
  font-size: 11px;
  color: var(--text-tertiary);
  margin-bottom: 4px;
}
.diff-side-line {
  display: flex;
  gap: 6px;
  align-items: baseline;
  min-width: 0;
}
.diff-method {
  font-weight: 700;
  font-size: 12px;
  font-family: 'SF Mono', Menlo, monospace;
}
.diff-url {
  font-size: 12px;
  font-family: 'SF Mono', Menlo, monospace;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}
.diff-side-meta {
  margin-top: 2px;
  font-size: 11px;
  color: var(--text-tertiary);
}
.diff-hint {
  font-size: 13px;
  color: var(--text-tertiary);
  padding: 8px 0;
}
.diff-stats {
  display: flex;
  gap: 10px;
  font-size: 12px;
  font-family: 'SF Mono', Menlo, monospace;
}
.diff-stat-add { color: #389e0d; }
.diff-stat-del { color: #cf1322; }
.diff-truncated { color: var(--text-tertiary); }
.diff-body {
  max-height: 52vh;
  overflow: auto;
  border: 1px solid var(--border-base);
  border-radius: 6px;
  font-family: 'SF Mono', Menlo, monospace;
  font-size: 12px;
  line-height: 1.5;
}
.diff-line {
  display: flex;
  white-space: pre-wrap;
  word-break: break-all;
  padding: 0 6px;
}
.diff-sign {
  width: 14px;
  flex-shrink: 0;
  user-select: none;
}
.diff-add { background: rgba(82, 196, 26, 0.12); }
.diff-del { background: rgba(207, 19, 38, 0.10); }
.diff-footer {
  display: flex;
  justify-content: flex-end;
}
</style>
