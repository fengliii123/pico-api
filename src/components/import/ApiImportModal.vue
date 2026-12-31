<script setup lang="ts">
// Import modal — supports two formats via a Segmented switch:
//   - cURL: paste one `curl …` command, creates a single request.
//   - OpenAPI / Swagger: paste a JSON spec, creates one request per
//     operation, grouped into folders by `tags`.
//
// Conflict policy on OpenAPI import: skip operations whose
// (method, pathname) already exists in the collection. Show counts in
// the preview pane so the user knows what will land.

import { computed, ref, watch } from 'vue'
import { Modal, Input, Button, Alert, Segmented, message, Tag, Upload } from 'ant-design-vue'
import { PlusOutlined, UploadOutlined } from '@ant-design/icons-vue'
import { useCollectionStore } from '@/stores/collection'
import { useRequestStore } from '@/stores/request'
import { useEnvironmentStore } from '@/stores/environment'
import { fromCurl } from '@/core/curl'
import { parseOpenApi, tagSegments } from '@/core/openapi/import'
import { parsePostmanCollection } from '@/core/postman/import'
import { looksLikeInsomniaExport, parseInsomniaExport } from '@/core/insomnia'
import { looksLikeHar, parseHarImport } from '@/core/har'
import FolderPicker from '@/components/tree/FolderPicker.vue'
import type { DraftRequest, HttpMethod, SavedRequest } from '@/core/types'
import { useI18n } from '@/i18n/useI18n'
import { fmt } from '@/i18n'
import { MAX_DEPTH } from '@/stores/collection'

type Mode = 'curl' | 'openapi' | 'apifox'

const { t } = useI18n()
const open = defineModel<boolean>('open', { default: false })

const collStore = useCollectionStore()
const reqStore = useRequestStore()

const mode = ref<Mode>('curl')
const text = ref('')
const error = ref('')
const warnings = ref<string[]>([])
const destinationFolder = ref<string | null>(null)
const folderPickerOpen = ref(false)

// Reset on open so the user starts fresh each time.
watch(open, v => {
  if (v) {
    mode.value = 'curl'
    text.value = ''
    error.value = ''
    warnings.value = []
    destinationFolder.value = null
    apifoxProjectId.value = ''
    apifoxAccessToken.value = ''
  }
})

const destinationLabel = computed(() => {
  if (!destinationFolder.value) return t.value.unfiledRoot
  const f = collStore.foldersById.get(destinationFolder.value)
  return f ? f.name : t.value.unfiledRoot
})


async function importCurl() {
  const result = fromCurl(text.value)
  warnings.value = result.warnings
  const draft = result.request
  // cURL commands often carry no usable name (parser defaults to
  // "Imported cURL") — appending a counter keeps repeat imports from
  // colliding with the previous one.
  const baseName = draft.name || 'Imported cURL'
  let name = baseName
  let n = 2
  while (collStore.requestList.some(r => r.folderId === destinationFolder.value && r.name.trim() === name.trim())) {
    name = `${baseName} ${n++}`
  }
  const created = await collStore.createRequest(destinationFolder.value, {
    name,
    method: draft.method,
    url: draft.url,
    headers: draft.headers,
    params: draft.params,
    body: draft.body
  })
  reqStore.loadFromSaved(created)
  message.success(t.value.imported)
  open.value = false
}


// Seed the {{baseUrl}} variable for the user so newly-imported URLs
// (which use the {{baseUrl}} placeholder) actually resolve when sent.
// Strategy:
//   - Use the active environment if there is one.
//   - Otherwise create a new environment named after the API + " env"
//     and auto-activate it.
//   - Add or overwrite the `baseUrl` variable. We overwrite (rather
//     than skip) so re-importing the same spec refreshes the URL if
//     the API host changes.
//
// This runs synchronously after the user clicks Import — so by the
// time they click Send on the first imported request, the variable
// is in place. (We use the environment store directly rather than
// re-routing through loadFromSaved.)
async function seedBaseUrlIntoEnvironment(value: string) {
  const envStore = useEnvironmentStore()
  let envId = envStore.activeEnvironmentId

  if (!envId) {
    // Auto-create a generic env so the user can immediately edit it.
    // createEnvironment() also activates it (Postman parity).
    const e = await envStore.createEnvironment(`Imported API ${new Date().toISOString().slice(0, 10)}`)
    e.variables = [{ key: 'baseUrl', value, enabled: true }]
    await envStore.updateEnvironmentVariables(e.id, e.variables)
    return
  }

  // Active env exists — add or refresh `baseUrl`.
  const env = envStore.environmentsById.get(envId)
  if (!env) return
  const idx = env.variables.findIndex(v => v.key === 'baseUrl')
  if (idx >= 0) {
    env.variables[idx]!.value = value
  } else {
    env.variables.push({ key: 'baseUrl', value, enabled: true })
  }
  await envStore.updateEnvironmentVariables(envId, env.variables)
}

// Live preview — re-parses as the user types so the count + conflict
// summary stays in sync. Failures land in `error` instead of throwing.
const openApiPreview = ref<ReturnType<typeof parseOpenApi> | null>(null)
watch([mode, text], () => {
  if (mode.value !== 'openapi' || !text.value.trim()) {
    openApiPreview.value = null
    return
  }
  try {
    const result = parseApiCollection(text.value)
    error.value = ''
    warnings.value = result.warnings
    openApiPreview.value = result
  } catch (e: any) {
    error.value = e?.message ?? t.value.couldNotParse
    openApiPreview.value = null
  }
})

// The OpenAPI tab accepts Postman Collection v2.x files too — auto-detected
// by shape (top-level `item` array / postman schema) so users don't have to
// know which format their backup is in. Postman is the lossless round-trip
// format for nested trees and same-path duplicates. Insomnia v4 exports and
// HAR captures are detected the same way and reuse this whole pipeline
// (preview, folder-scope dedup, nested-folder creation).
function parseApiCollection(text: string): ReturnType<typeof parseOpenApi> {
  if (text.trimStart().startsWith('{') || text.trimStart().startsWith('[')) {
    try {
      const probe = JSON.parse(text)
      if (Array.isArray(probe?.item) || String(probe?.info?.schema ?? '').includes('getpostman')) {
        return parsePostmanCollection(text)
      }
      if (looksLikeInsomniaExport(probe)) {
        return parseInsomniaExport(text)
      }
      if (looksLikeHar(probe)) {
        return parseHarImport(text)
      }
    } catch (e: any) {
      if (e instanceof SyntaxError) {
        /* not JSON at all — let the OpenAPI parser produce its error */
      } else {
        // A recognized Insomnia/HAR document that failed to parse should
        // surface its own error, not a misleading OpenAPI one.
        throw e
      }
    }
  }
  return parseOpenApi(text)
}

// Build the existing (folder, method, pathname) set once per import so we
// can dedup without scanning the collection for every operation. Scoped to
// the DESTINATION FOLDER on purpose: re-importing a spec into the folders
// it came from skips cleanly, while restoring the same spec into a fresh
// folder imports everything (the collection-level scope used to skip
// requests that lived anywhere else, which made round-trip restores lose
// most of the tree).
function existingKeysFor(folderId: string | null): Set<string> {
  const prefix = `${folderId ?? ''}|`
  const s = new Set<string>()
  for (const r of collStore.requestList) {
    if ((r.folderId ?? '') + '|' !== prefix) continue
    s.add(`${prefix}${r.method.toUpperCase()}|${pathnameOf(r.url)}`)
  }
  return s
}

function pathnameOf(url: string): string {
  try {
    const u = new URL(url, 'http://placeholder')
    return u.pathname
  } catch {
    // Strip query string if URL() fails
    const i = url.indexOf('?')
    return (i >= 0 ? url.slice(0, i) : url).replace(/^https?:\/\/[^/]+/, '')
  }
}

const tagCounts = computed(() => {
  const p = openApiPreview.value
  if (!p) return []
  const m = new Map<string, number>()
  for (const op of p.operations) {
    const tag = op.tag || t.value.untaggedGroup
    m.set(tag, (m.get(tag) ?? 0) + 1)
  }
  return Array.from(m.entries()).sort((a, b) => a[0].localeCompare(b[0]))
})

const conflictCount = computed(() => {
  const p = openApiPreview.value
  if (!p) return 0
  const existing = existingKeysFor(destinationFolder.value)
  let n = 0
  for (const op of p.operations) {
    const key = `${destinationFolder.value ?? ''}|${op.request.method.toUpperCase()}|${pathnameOf(op.request.url)}`
    if (existing.has(key)) n++
  }
  return n
})

const willImportCount = computed(() => {
  const p = openApiPreview.value
  if (!p) return 0
  return p.operations.length - conflictCount.value
})

async function importOpenApi() {
  const p = openApiPreview.value
  if (!p) {
    error.value = t.value.nothingToImport
    return
  }

  // Seed `baseUrl` into the active environment (or create one) so the
  // {{baseUrl}} placeholders we just baked into every URL can resolve.
  // Without this, the user has to manually set the variable — and the
  // previous bug was exactly that people didn't notice the URL was
  // a literal server host.
  if (p.baseUrlValue) {
    await seedBaseUrlIntoEnvironment(p.baseUrlValue)
  }

  // Folder-scoped duplicate set (see existingKeysFor above).
  const existing = existingKeysFor(destinationFolder.value)
  // Tag → folder id cache so multiple ops with the same tag share a folder.
  const folderByTag = new Map<string, string | null>()

  // Folders whose requests were all dropped as duplicates still exist in
  // the export's doc.tags — recreate them (empty) so the tree shape
  // survives instead of silently vanishing.
  async function ensureFolderPath(tag: string) {
    let parent: string | null = destinationFolder.value
    for (const seg of tagSegments(tag)) {
      const cacheKey = (parent ?? '') + '/' + seg
      if (folderByTag.has(cacheKey)) {
        parent = folderByTag.get(cacheKey) ?? null
        continue
      }
      const existingChild = collStore.folderList.find(
        f => f.parentId === parent && f.name === seg
      )
      if (existingChild) {
        folderByTag.set(cacheKey, existingChild.id)
        parent = existingChild.id
        continue
      }
      const folder = await collStore.createFolder(parent, seg)
      folderByTag.set(cacheKey, folder.id)
      parent = folder.id
    }
    return parent
  }
  for (const tagPath of p.tagOnlyFolders ?? []) {
    await ensureFolderPath(tagPath)
  }

  let imported = 0
  let skipped = 0
  // Load the first imported request into the editor so the user sees
  // immediate feedback.
  let firstCreated: SavedRequest | null = null

  for (const op of p.operations) {
    // Folder creation happens BEFORE the duplicate check: a request that
    // already exists elsewhere in the collection is skipped as a duplicate,
    // but its folder path must still be created — otherwise every folder
    // whose requests are all duplicates silently vanishes from the
    // imported tree ("示例 skipped, but it had folders and requests").
    const tag = op.tag || ''
    let folderId: string | null = destinationFolder.value
    if (tag) {
      folderId = (await ensureFolderPath(tag)) ?? folderId
    }

    const key = `${folderId ?? ''}|${op.request.method.toUpperCase()}|${pathnameOf(op.request.url)}`
    if (existing.has(key)) {
      skipped++
      continue
    }
    existing.add(key)

    try {
      const created = await collStore.createRequest(folderId, {
        name: op.request.name,
        method: op.request.method as HttpMethod,
        url: op.request.url,
        headers: op.request.headers,
        params: op.request.params,
        body: op.request.body
      })
      if (!firstCreated) firstCreated = created
      imported++
    } catch (e: any) {
      // Same-name (or other per-request creation) conflicts skip this
      // entry instead of aborting the whole import — matching the
      // method+path dedupe behaviour above.
      skipped++
      continue
    }
  }

  if (firstCreated) reqStore.loadFromSaved(firstCreated)
  message.success(
    fmt(t.value.importedRequestsSummary, { n: imported }) +
    (skipped > 0 ? fmt(t.value.skippedDuplicatesSummary, { n: skipped }) : '')
  )
  open.value = false
}

async function onImport() {
  error.value = ''
  warnings.value = []
  if (!text.value.trim()) {
    error.value = t.value.pasteFirst
    return
  }
  // OpenAPI mode parses live in the watch above; if that parse failed
  // there is no preview and nothing to import — surface the same error
  // the preview already showed instead of a bare "nothing to import".
  if (mode.value === 'openapi' && !openApiPreview.value) {
    if (!error.value) error.value = t.value.couldNotParse
    return
  }
  try {
    if (mode.value === 'curl') {
      await importCurl()
    } else {
      await importOpenApi()
    }
  } catch (e: any) {
    // The store throws machine codes like "requestNameConflict:<name>" —
    // translate them instead of leaking the raw key to the user.
    const raw = String(e?.message ?? '')
    const conflict = raw.match(/^(requestNameConflict|folderNameConflict):([\s\S]+)$/)
    if (conflict) {
      error.value = (conflict[1] === 'folderNameConflict'
        ? t.value.folderNameExists
        : t.value.requestNameExists) + `: ${conflict[2]}`
    } else {
      error.value = raw || (mode.value === 'curl' ? t.value.couldNotParseCurl : t.value.importFailed)
    }
  }
}

// File upload: read the file as text into the textarea so the user can
// review before importing. We deliberately don't auto-trigger Import —
// the user might want to tweak the title or see the preview first.
async function onFileSelected(file: File) {
  if (!file) return
  // Cap file size at 10MB to avoid pathological inputs locking the UI.
  if (file.size > 10 * 1024 * 1024) {
    error.value = fmt(t.value.fileTooLarge, { size: (file.size / 1024 / 1024).toFixed(1) })
    return
  }
  try {
    const text2 = await file.text()
    text.value = text2
    error.value = ''
    message.success(fmt(t.value.loadedFileName, { name: file.name }))
  } catch (e: any) {
    error.value = `${t.value.couldNotReadFile}: ${e?.message ?? e}`
  }
}

// antd Upload's beforeUpload returns false to suppress auto-upload; we
// read the file ourselves and stop the upload pipeline.
function onUploadBeforeUpload(file: File): boolean {
  void onFileSelected(file)
  return false
}

// Placeholders are bound through `curlPlaceholder` (computed) instead of
// inline template literals — writing backticks inside :placeholder="..."
// tripped the Vue template parser.
const curlPlaceholder = computed(() =>
  mode.value === 'curl'
    ? `curl 'https://api.example.com/v1/users' -H 'Authorization: Bearer xxx' -d '{"name":"abc"}'`
    : '{ "openapi": "3.0.0", "info": { "title": "…", "version": "1.0" }, "paths": { … } }'
)

const importUrl = ref('')
const fetchingFromUrl = ref(false)

function isUrlLike(s: string): boolean {
  const t = s.trim()
  return t.startsWith('http://') || t.startsWith('https://')
}

async function importFromUrl() {
  const url = importUrl.value.trim()
  if (!url) return
  if (!isUrlLike(url)) {
    error.value = t.value.invalidImportUrl
    return
  }
  fetchingFromUrl.value = true
  error.value = ''
  try {
    const res = await fetch(url)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const content = await res.text()
    text.value = content
    importUrl.value = ''
    message.success(t.value.imported)
  } catch (e: any) {
    error.value = `${t.value.invalidImportUrl} (${e?.message ?? e})`
  } finally {
    fetchingFromUrl.value = false
  }
}

// Apifox Open API: POST /v1/projects/{projectId}/export-openapi
// returns the project as an OpenAPI 3.0 JSON document, which we feed
// straight into parseOpenApi by switching to the openapi mode.
const apifoxProjectId = ref('')
const apifoxAccessToken = ref('')
const fetchingFromApifox = ref(false)

async function fetchFromApifox() {
  const projectId = apifoxProjectId.value.trim()
  const token = apifoxAccessToken.value.trim()
  if (!projectId || !token) return

  fetchingFromApifox.value = true
  error.value = ''
  try {
    const res = await fetch(
      `https://api.apifox.com/api/v1/projects/${encodeURIComponent(projectId)}/export-openapi`,
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'X-Apifox-Api-Version': '2024-03-28',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          scope: 'ALL_RESOURCES',
          oasVersion: '3.0',
          options: {}
        })
      }
    )
    if (!res.ok) {
      // Apifox error body shape: { errors: [{code, message}] }
      let detail = ''
      try {
        const body = await res.json()
        const errs = body?.errors
        if (Array.isArray(errs) && errs.length > 0) {
          detail = errs.map((e: any) => e?.message).filter(Boolean).join('; ')
        } else if (typeof body?.message === 'string') {
          detail = body.message
        }
      } catch {
        // response wasn't JSON — fall back to status text
      }
      if (res.status === 401 || res.status === 403) {
        throw new Error(t.value.apifoxTokenInvalid)
      }
      if (res.status === 404) {
        throw new Error(t.value.apifoxProjectNotFound)
      }
      throw new Error(`HTTP ${res.status}${detail ? `: ${detail}` : ''}`)
    }
    const content = await res.text()
    text.value = content
    // Switch to openapi mode so the user sees the preview + can tweak
    // before clicking Import. Don't auto-trigger importOpenApi — the
    // user might want to verify the operation count first.
    mode.value = 'openapi'
    message.success(t.value.imported)
  } catch (e: any) {
    error.value = e?.message ?? String(e)
  } finally {
    fetchingFromApifox.value = false
  }
}

const showNewFolderInput = ref(false)
const newFolderInputName = ref('')

function openNewFolderInput() {
  newFolderInputName.value = t.value.newFolderName
  showNewFolderInput.value = true
}

async function confirmNewFolder() {
  const name = newFolderInputName.value.trim()
  if (!name) {
    message.warning(t.value.nameRequired)
    return
  }
  if (!collStore.canAddChild(destinationFolder.value)) {
    message.warning(fmt(t.value.maxFolderDepthReached, { n: MAX_DEPTH }))
    return
  }
  try {
    await collStore.createFolder(destinationFolder.value, name)
    showNewFolderInput.value = false
  } catch (e: any) {
    message.error(e?.message ?? t.value.couldNotCreateFolder)
  }
}

function cancelNewFolder() {
  showNewFolderInput.value = false
  newFolderInputName.value = ''
}
</script>

<template>
  <Modal
    :open="open"
    :title="t.importApi"
    width="min(780px, 92vw)"
    :footer="null"
    centered
    wrap-class-name="import-api-modal-wrap"
    @cancel="open = false"
  >
    <div class="import-scroll-area">
    <div class="import-mode-row">
      <Segmented
        v-model:value="mode"
        :options="[
          { value: 'curl', label: t.curl },
          { value: 'openapi', label: t.openapiSwagger },
          { value: 'apifox', label: t.apifox }
        ]"
      />
    </div>

    <div v-if="mode === 'openapi'" class="import-actions-row">
      <Input
        v-model:value="importUrl"
        size="small"
        :placeholder="t.importFromUrl"
        class="import-url-input"
        @press-enter="importFromUrl"
      />
      <Button
        size="small"
        :loading="fetchingFromUrl"
        :disabled="!importUrl.trim()"
        @click="importFromUrl"
      >
        {{ t.importFromUrl }}
      </Button>
      <Upload
        :before-upload="onUploadBeforeUpload"
        :show-upload-list="false"
        accept=".json,.yaml,.yml,application/json"
      >
        <Button size="small">
          <template #icon><UploadOutlined /></template>
          {{ t.chooseFileEllipsis }}
        </Button>
      </Upload>
    </div>

    <div class="import-destination">
      <label class="dest-label">{{ t.folder }}:</label>
      <FolderPicker
        v-model:visible="folderPickerOpen"
        :current-folder-id="destinationFolder"
        @select="(id: string | null) => (destinationFolder = id)"
      >
        <Button size="small">{{ destinationLabel }}</Button>
      </FolderPicker>
      <template v-if="!showNewFolderInput">
        <Button size="small" @click="openNewFolderInput">
          <template #icon><PlusOutlined /></template>
          {{ t.newFolderName }}
        </Button>
      </template>
      <template v-else>
        <Input
          v-model:value="newFolderInputName"
          size="small"
          :placeholder="t.newFolderName"
          class="new-folder-inline-input"
          @press-enter="confirmNewFolder"
          @keydown.esc="cancelNewFolder"
        />
        <Button size="small" type="primary" @click="confirmNewFolder">
          {{ t.confirm }}
        </Button>
        <Button size="small" @click="cancelNewFolder">
          {{ t.cancel }}
        </Button>
      </template>
    </div>

    <p v-if="mode === 'curl'" class="import-hint">
      {{ t.pasteCurlHint }}
    </p>
    <p v-else-if="mode === 'openapi'" class="import-hint">
      {{ t.pasteOpenapiHint }}
    </p>
    <p v-else class="import-hint">
      {{ t.apifoxHint }}
    </p>

    <div v-if="mode === 'apifox'" class="apifox-form">
      <div class="apifox-row">
        <label class="apifox-label">{{ t.apifoxProjectId }}</label>
        <Input
          v-model:value="apifoxProjectId"
          size="small"
          :placeholder="t.apifoxProjectId"
          class="apifox-input"
          @press-enter="fetchFromApifox"
        />
      </div>
      <div class="apifox-row">
        <label class="apifox-label">{{ t.apifoxAccessToken }}</label>
        <Input.Password
          v-model:value="apifoxAccessToken"
          size="small"
          :placeholder="t.apifoxAccessToken"
          class="apifox-input"
          @press-enter="fetchFromApifox"
        />
      </div>
      <div class="apifox-actions">
        <Button
          type="primary"
          size="small"
          :loading="fetchingFromApifox"
          :disabled="!apifoxProjectId.trim() || !apifoxAccessToken.trim()"
          @click="fetchFromApifox"
        >
          {{ t.fetchFromApifox }}
        </Button>
      </div>
    </div>

    <Input.TextArea
      v-else
      v-model:value="text"
      :rows="10"
      :placeholder="curlPlaceholder"
      class="import-textarea"
      :spellcheck="false"
    />

    <!-- OpenAPI live preview -->
    <div v-if="mode === 'openapi' && openApiPreview" class="import-preview">
      <div class="preview-summary">
        <Tag color="blue">{{ openApiPreview.operations.length }} {{ t.unitOperations }}</Tag>
        <Tag color="orange">{{ tagCounts.length }} {{ t.unitTags }}</Tag>
        <Tag v-if="conflictCount > 0" color="red">{{ conflictCount }} {{ t.duplicatesSkipped }}</Tag>
      </div>
      <details v-if="tagCounts.length > 0" class="preview-tags-details">
        <summary class="preview-tags-summary">{{ t.previewTagsDetails }}（{{ tagCounts.length }}）</summary>
        <div class="preview-tags">
          <span v-for="[tag, count] in tagCounts" :key="tag" class="preview-tag-row">
            <span class="preview-tag-name">{{ tag }}</span>
            <span class="preview-tag-count">{{ count }}</span>
          </span>
        </div>
      </details>
    </div>

    <Alert v-if="error" type="error" :message="error" show-icon class="import-alert" />
    <Alert
      v-if="warnings.length > 0"
      type="warning"
      show-icon
      class="import-alert"
      :message="t.headsUp"
    >
      <ul class="warning-list">
        <li v-for="(w, idx) in warnings" :key="idx">{{ w }}</li>
      </ul>
    </Alert>

    </div><!-- /import-scroll-area -->

    <div class="import-actions import-footer-sticky">
      <Button @click="open = false">{{ t.cancel }}</Button>
      <Button type="primary" :disabled="!text.trim()" @click="onImport">
        <template #icon><PlusOutlined /></template>
        {{ mode === 'openapi' && willImportCount > 0 ? `${t.import} ${willImportCount} ${t.unitOperations}` : t.import }}
      </Button>
    </div>
  </Modal>
</template>

<style scoped>
.import-mode-row {
  margin-bottom: 12px;
}
/* URL import + file import on their own row, below the mode switch —
 * predictable on every width, and the URL input gets the full remaining
 * width instead of a fixed 320px slice. */
.import-actions-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 12px;
}
.import-url-input {
  flex: 1;
  min-width: 160px;
}
.import-destination {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 12px;
}
.dest-label {
  font-size: 12px;
  color: var(--text-secondary);
  font-weight: 500;
  flex-shrink: 0;
}
.new-folder-inline-input {
  width: 180px;
}
.import-hint {
  font-size: 13px;
  color: var(--text-secondary);
  margin: 0 0 8px;
}
.import-hint code {
  background: var(--border-base);
  padding: 1px 4px;
  border-radius: 3px;
  font-family: 'SF Mono', 'Menlo', monospace;
  font-size: 11px;
}
.apifox-form {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-bottom: 12px;
}
.apifox-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.apifox-label {
  font-size: 12px;
  color: var(--text-secondary);
  font-weight: 500;
  width: 88px;
  flex-shrink: 0;
}
.apifox-input {
  flex: 1;
}
.apifox-actions {
  display: flex;
  justify-content: flex-end;
}
.import-textarea :deep(textarea) {
  font-family: 'SF Mono', 'Menlo', 'Consolas', monospace;
  font-size: 12px;
}
/* A pasted 2000-line export must not push the import button off-screen:
   clamp the textarea and preview, scroll internally instead. */
.import-textarea :deep(textarea) {
  max-height: 280px;
  overflow-y: auto;
}
.import-scroll-area {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
}
.import-footer-sticky {
  flex: 0 0 auto;
  margin: 0 -24px;
  padding: 12px 24px;
  background: var(--bg-base);
  border-top: 1px solid var(--border-base);
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}
.import-preview {
  margin-top: 12px;
  padding: 10px 12px;
  border: 1px solid var(--border-base);
  border-radius: 4px;
  background: var(--bg-muted);
}
.preview-summary {
  display: flex;
  gap: 6px;
  margin-bottom: 8px;
}
.preview-tags-details {
  margin-top: 8px;
  font-size: 12px;
}
.preview-tags-summary {
  cursor: pointer;
  user-select: none;
  color: var(--text-secondary);
}
.preview-tags {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 12px;
  margin-top: 6px;
}
.preview-tag-row {
  display: flex;
  justify-content: space-between;
  padding: 2px 0;
}
.preview-tag-name { color: var(--text-primary); }
.preview-tag-count {
  color: var(--text-tertiary);
  font-family: 'SF Mono', 'Menlo', monospace;
}
.import-alert { margin-top: 12px; }
.warning-list {
  margin: 4px 0 0;
  padding-left: 16px;
  font-size: 12px;
}
.import-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 16px;
}
</style>

<style>
/* The antd Modal teleports its own wrapper elements (wrap div + modal
   body) OUTSIDE the component root, so they never carry this component's
   scoped attribute — the body clamp must live in an unscoped block. The
   wrap class is unique to this modal, so the selector is safe. */
.import-api-modal-wrap .ant-modal-body {
  /* Flex column: the content area scrolls, the action row stays pinned
     without participating in the scroll. The 220px reserves the modal
     header + action row + centered margins, so the overlay wrap itself
     never overflows the viewport (no browser-edge scrollbar). */
  max-height: calc(100vh - 220px);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
</style>
