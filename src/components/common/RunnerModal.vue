<script setup lang="ts">
// Collection runner (minimal): send the folder's direct requests in order,
// with an optional delay, and summarize what came back. v1 scope: no
// pre/post script execution; requests DO go through the regular pipeline
// (variables, auth incl. oauth2, global setting defaults) and are recorded
// in history like normal sends.
import { computed, ref, watch } from 'vue'
import { Modal, Button, Checkbox, InputNumber, Tag } from 'ant-design-vue'
import { PlayCircleOutlined, StopOutlined } from '@ant-design/icons-vue'
import { useCollectionStore } from '@/stores/collection'
import { useEnvironmentStore } from '@/stores/environment'
import { useSettingsStore } from '@/stores/settings'
import { normalize, execute, type NormalizedRequest } from '@/core/http'
import { buildLookup } from '@/core/variables'
import { withOauth2Token, OAuthTokenError } from '@/core/oauth'
import { applyGlobalSettingDefaults } from '@/core/defaults'
import { history as historyDb } from '@/db'
import { uid } from '@/utils/id'
import { deepClone } from '@/utils/clone'
import { methodColor } from '@/utils/methodColors'
import type { DraftRequest, HistoryEntry, SavedRequest } from '@/core/types'
import { useI18n } from '@/i18n/useI18n'
import { fmt } from '@/i18n'

const { t } = useI18n()

const props = defineProps<{
  open: boolean
  folderId: string | null
  folderName: string
}>()

const emit = defineEmits<{
  (e: 'update:open', value: boolean): void
}>()

const collStore = useCollectionStore()
const envStore = useEnvironmentStore()
const settingsStore = useSettingsStore()

type RunStatus = 'pending' | 'running' | 'done' | 'failed' | 'aborted' | 'skipped'

interface RunRow {
  id: string
  request: SavedRequest
  enabled: boolean
  status: RunStatus
  httpStatus: number | null
  time: number | null
  error: string
}

const rows = ref<RunRow[]>([])
const delayMs = ref(0)
const running = ref(false)
let abortCtrl: AbortController | null = null

watch(() => props.open, (open) => {
  if (!open) return
  abortCtrl?.abort()
  abortCtrl = null
  running.value = false
  rows.value = collStore.requestList
    .filter(r => r.folderId === props.folderId)
    .sort((a, b) => a.order - b.order)
    .map(r => ({
      id: r.id,
      request: r,
      enabled: true,
      status: 'pending' as RunStatus,
      httpStatus: null,
      time: null,
      error: ''
    }))
})

const enabledCount = computed(() => rows.value.filter(r => r.enabled).length)
const okCount = computed(() => rows.value.filter(r => r.status === 'done' && (r.httpStatus ?? 0) >= 200 && (r.httpStatus ?? 0) < 400).length)
const failCount = computed(() => rows.value.filter(r => r.status === 'failed' || r.status === 'aborted' || (r.status === 'done' && (r.httpStatus ?? 0) >= 400)).length)
const finished = computed(() => !running.value && rows.value.some(r => r.status !== 'pending' && r.status !== 'skipped'))

function close() {
  if (running.value) abortCtrl?.abort()
  emit('update:open', false)
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise(resolve => {
    const id = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => {
      clearTimeout(id)
      resolve()
    }, { once: true })
  })
}

function buildEntry(request: SavedRequest, status: number, time: number, size: number, preview?: string): HistoryEntry {
  const draft: DraftRequest = request
  return {
    id: uid(),
    requestId: request.id,
    folderId: request.folderId,
    name: request.name || '(unnamed)',
    method: request.method,
    url: request.url,
    status,
    time,
    size,
    sentAt: Date.now(),
    responsePreview: preview ? preview.slice(0, 16 * 1024) : undefined,
    snapshot: {
      headers: deepClone(request.headers),
      params: deepClone(request.params),
      body: deepClone(request.body)
    }
  }
}

async function runAll() {
  if (running.value || enabledCount.value === 0) return
  running.value = true
  abortCtrl = new AbortController()
  const signal = abortCtrl.signal
  const lookup = buildLookup(envStore.activeVariables, envStore.globals.variables)
  const globalDefaults = {
    timeoutMs: settingsStore.defaultTimeoutMs,
    maxResponseSizeMb: settingsStore.defaultMaxResponseSizeMb
  }

  for (const row of rows.value) {
    if (!row.enabled) continue
    if (signal.aborted) {
      row.status = 'skipped'
      continue
    }
    row.status = 'running'
    row.error = ''
    try {
      let draft: DraftRequest = row.request
      try {
        draft = await withOauth2Token(draft, lookup, { signal })
      } catch (e: any) {
        row.status = 'failed'
        row.error =
          e instanceof OAuthTokenError && e.message === 'missing-fields'
            ? t.value.oauthTokenMissing
            : e?.message ?? 'unknown'
        if (settingsStore.autoSaveHistory) {
          await historyDb.add(buildEntry(row.request, 0, 0, 0))
        }
        continue
      }
      const merged: DraftRequest = {
        ...draft,
        settings: applyGlobalSettingDefaults(draft.settings, globalDefaults)
      }
      const normalized: NormalizedRequest = normalize(merged, envStore.activeVariables, envStore.globals.variables)
      const result = await execute(normalized, {
        sendBrowserCookies: settingsStore.sendBrowserCookies,
        signal
      })
      row.httpStatus = result.status
      row.time = result.time
      row.status = 'done'
      if (settingsStore.autoSaveHistory) {
        await historyDb.add(buildEntry(row.request, result.status, result.time, result.body.size, result.body.text))
      }
    } catch (e: any) {
      if (e?.name === 'AbortError' || signal.aborted) {
        row.status = 'aborted'
      } else {
        row.status = 'failed'
        row.error = e?.message ?? 'unknown'
      }
      if (settingsStore.autoSaveHistory) {
        await historyDb.add(buildEntry(row.request, 0, 0, 0))
      }
    }
    if (delayMs.value > 0 && !signal.aborted) {
      await sleep(delayMs.value, signal)
    }
  }
  running.value = false
}

function statusLabel(row: RunRow): string {
  switch (row.status) {
    case 'pending': return t.value.runnerPending
    case 'running': return t.value.runnerRunning
    case 'failed': return t.value.runnerFailed
    case 'aborted': return t.value.runnerAborted
    case 'skipped': return t.value.runnerSkipped
    case 'done': return String(row.httpStatus ?? '')
  }
}
</script>

<template>
  <Modal
    :open="open"
    :title="`${t.runFolder} — ${folderName}`"
    width="min(640px, 94vw)"
    :footer="null"
    @cancel="close"
  >
    <div class="runner">
      <div v-if="rows.length === 0" class="runner-empty">{{ t.runnerNoRequests }}</div>
      <template v-else>
        <div class="runner-hint">{{ t.runnerDirectOnly }} {{ t.runnerNoScripts }}</div>

        <div class="runner-rows">
          <div v-for="row in rows" :key="row.id" class="runner-row" :class="{ disabled: !row.enabled }">
            <Checkbox
              :checked="row.enabled"
              :disabled="running"
              @update:checked="(v: any) => row.enabled = !!v"
            />
            <span
              class="runner-method"
              :style="{ color: methodColor(row.request.method) }"
            >
              {{ row.request.method }}
            </span>
            <span class="runner-name" :title="row.request.url">{{ row.request.name }}</span>
            <span v-if="row.time !== null" class="runner-time">{{ row.time }}ms</span>
            <Tag
              v-if="row.status !== 'pending'"
              class="runner-status"
              :class="'is-' + row.status"
            >
              {{ statusLabel(row) }}<template v-if="row.error"> — {{ row.error }}</template>
            </Tag>
          </div>
        </div>

        <div class="runner-controls">
          <label class="runner-delay">
            {{ t.runnerDelay }}
            <InputNumber v-model:value="delayMs" :min="0" :step="100" size="small" />
          </label>
          <div class="runner-summary" v-if="finished">
            {{ fmt(t.runnerDone, { ok: okCount, fail: failCount }) }}
          </div>
          <div class="runner-actions">
            <Button v-if="running" danger size="small" @click="abortCtrl?.abort()">
              <template #icon><StopOutlined /></template>
              {{ t.cancel }}
            </Button>
            <Button
              v-else
              type="primary"
              size="small"
              :disabled="enabledCount === 0"
              @click="runAll"
            >
              <template #icon><PlayCircleOutlined /></template>
              {{ t.runnerStart }}
            </Button>
          </div>
        </div>
      </template>
    </div>
  </Modal>
</template>

<style scoped>
.runner {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.runner-empty {
  padding: 16px 0;
  text-align: center;
  color: var(--text-tertiary);
}
.runner-hint {
  font-size: 12px;
  color: var(--text-tertiary);
}
.runner-rows {
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 46vh;
  overflow-y: auto;
}
.runner-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 6px;
  border-radius: 6px;
  min-width: 0;
}
.runner-row.disabled { opacity: 0.45; }
.runner-method {
  font-weight: 700;
  font-size: 11px;
  font-family: 'SF Mono', Menlo, monospace;
  width: 46px;
  flex-shrink: 0;
}
.runner-name {
  font-size: 13px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
  flex: 1;
}
.runner-time {
  font-size: 11px;
  color: var(--text-tertiary);
  font-family: 'SF Mono', Menlo, monospace;
  flex-shrink: 0;
}
.runner-status {
  flex-shrink: 0;
  margin-inline-end: 0;
  font-family: 'SF Mono', Menlo, monospace;
  font-size: 11px;
}
.runner-status.is-done { color: #389e0d; }
.runner-status.is-failed,
.runner-status.is-aborted { color: #cf1322; }
.runner-status.is-running { color: var(--accent); }
.runner-status.is-skipped,
.runner-status.is-pending { color: var(--text-tertiary); }
.runner-controls {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  padding-top: 4px;
  border-top: 1px solid var(--border-base);
}
.runner-delay {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: var(--text-secondary);
}
.runner-summary {
  font-size: 13px;
  color: var(--text-secondary);
  flex: 1;
}
.runner-actions {
  margin-left: auto;
}
</style>
