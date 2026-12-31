<script setup lang="ts">
// Read-only view of the browser cookie jar (chrome.cookies). Global — lives
// in Settings because it describes the browser context sends may use, not
// any single request. Nothing here leaves the machine.
import { computed, onMounted, ref } from 'vue'
import { Button, Empty, Input, Spin } from 'ant-design-vue'
import { ReloadOutlined } from '@ant-design/icons-vue'
import { useI18n } from '@/i18n/useI18n'

interface CookieRow {
  name: string
  value: string
  domain: string
  path: string
  secure: boolean
  httpOnly: boolean
}

const { t } = useI18n()
const cookies = ref<CookieRow[]>([])
const loading = ref(false)
const unsupported = ref(false)
const filter = ref('')

async function loadCookies() {
  loading.value = true
  try {
    const api = (globalThis as any).chrome?.cookies
    if (!api?.getAll) {
      unsupported.value = true
      cookies.value = []
      return
    }
    const jar = (await api.getAll({})) as CookieRow[]
    unsupported.value = false
    cookies.value = jar
  } catch {
    unsupported.value = true
  } finally {
    loading.value = false
  }
}

onMounted(loadCookies)

const filtered = computed(() => {
  const q = filter.value.trim().toLowerCase()
  if (!q) return cookies.value
  return cookies.value.filter(c => `${c.domain} ${c.name}`.toLowerCase().includes(q))
})

const groups = computed(() => {
  const byDomain = new Map<string, CookieRow[]>()
  for (const c of filtered.value) {
    const d = c.domain || '(?)'
    const list = byDomain.get(d) ?? []
    list.push(c)
    byDomain.set(d, list)
  }
  return [...byDomain.entries()].sort((a, b) => a[0].localeCompare(b[0]))
})
</script>

<template>
  <div class="cookie-viewer">
    <div class="cookie-toolbar">
      <Input
        v-model:value="filter"
        :placeholder="t.cookieFilterPlaceholder"
        size="small"
        allow-clear
      />
      <Button size="small" :loading="loading" @click="loadCookies">
        <template #icon><ReloadOutlined /></template>
        {{ t.refresh }}
      </Button>
    </div>

    <div v-if="loading && cookies.length === 0" class="cookie-status"><Spin size="small" /></div>
    <div v-else-if="unsupported" class="cookie-status cookie-unsupported">{{ t.cookieDevHint }}</div>
    <div v-else-if="filtered.length === 0" class="cookie-status">
      <Empty :description="t.cookieEmpty" :image="Empty.PRESENTED_IMAGE_SIMPLE" />
    </div>

    <template v-else>
      <p class="cookie-summary">{{ filtered.length }} {{ t.cookieCountUnit }}</p>
      <div v-for="[domain, rows] in groups" :key="domain" class="cookie-group">
        <div class="cookie-domain">{{ domain }}</div>
        <div v-for="c in rows" :key="domain + c.path + c.name" class="cookie-row">
          <div class="cookie-line">
            <span class="cookie-name">{{ c.name }}</span>
            <span v-if="c.secure" class="cookie-flag">Secure</span>
            <span v-if="c.httpOnly" class="cookie-flag">HttpOnly</span>
          </div>
          <div class="cookie-value" :title="c.value">{{ c.value }}</div>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.cookie-viewer {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.cookie-toolbar {
  display: flex;
  gap: 8px;
}
.cookie-status {
  padding: 12px 0;
  text-align: center;
  color: var(--text-tertiary);
  font-size: 13px;
}
.cookie-unsupported {
  border: 1px dashed var(--border-base);
  border-radius: 6px;
  padding: 16px;
}
.cookie-summary {
  margin: 0;
  font-size: 12px;
  color: var(--text-tertiary);
}
.cookie-group {
  border: 1px solid var(--border-base);
  border-radius: 6px;
  overflow: hidden;
}
.cookie-domain {
  padding: 5px 10px;
  background: var(--bg-muted);
  font-size: 12px;
  font-weight: 600;
  font-family: 'SF Mono', Menlo, monospace;
}
.cookie-row {
  padding: 6px 10px;
  border-top: 1px solid var(--border-base);
}
.cookie-line {
  display: flex;
  align-items: center;
  gap: 6px;
}
.cookie-name {
  font-weight: 600;
  font-size: 12px;
  font-family: 'SF Mono', Menlo, monospace;
}
.cookie-flag {
  font-size: 10px;
  padding: 1px 5px;
  border-radius: 8px;
  background: var(--bg-muted);
  color: var(--text-tertiary);
}
.cookie-value {
  margin-top: 2px;
  font-size: 11px;
  color: var(--text-secondary);
  font-family: 'SF Mono', Menlo, monospace;
  word-break: break-all;
  max-height: 3.5em;
  overflow: hidden;
}
</style>
