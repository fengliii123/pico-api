<script setup lang="ts">
// Right-click context menu for the collection tree. Renders different
// items based on `kind` (folder / request / root). Emits a single
// `action` event with the action name; the parent dispatches to its own
// business logic (create/rename/delete/duplicate/etc).

import { computed, nextTick, ref, watch } from 'vue'
import {
  FolderAddOutlined,
  FileAddOutlined,
  EditOutlined,
  DeleteOutlined,
  CopyOutlined,
  SnippetsOutlined,
  ExportOutlined,
  CodeOutlined,
  PlayCircleOutlined
} from '@ant-design/icons-vue'
import { useI18n } from '@/i18n/useI18n'

const props = defineProps<{
  visible: boolean
  x: number
  y: number
  kind: 'folder' | 'request' | 'root'
  targetId: string | null
}>()

const emit = defineEmits<{
  (e: 'action', name: string, targetId: string | null): void
  (e: 'close'): void
}>()

const { t } = useI18n()

// Nodes at the bottom of the tree are the most common right-click target,
// and a viewport-anchored menu would run off the bottom of the window.
// Render at the click point first, measure the menu, then flip it up/left
// when it would overflow (8px margin).
const menuEl = ref<HTMLElement | null>(null)
const pos = ref({ x: 0, y: 0 })

watch(() => props.visible, async (v) => {
  if (!v) return
  pos.value = { x: props.x, y: props.y }
  await nextTick()
  const el = menuEl.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  let { x, y } = props
  if (y + rect.height > window.innerHeight - 8) {
    y = Math.max(8, window.innerHeight - rect.height - 8)
  }
  if (x + rect.width > window.innerWidth - 8) {
    x = Math.max(8, window.innerWidth - rect.width - 8)
  }
  pos.value = { x, y }
})
</script>

<template>
  <Teleport to="body">
    <ul
      v-if="visible"
      class="ctx-menu"
      ref="menuEl"
      :style="{ left: pos.x + 'px', top: pos.y + 'px' }"
      @click.stop
    >
      <template v-if="kind === 'folder' && targetId">
        <!-- Requests outnumber folders in day-to-day use — creation actions
             come first, request before folder (mirrors the empty-state and
             command-palette ordering). -->
        <li @click="emit('action', 'new-request', targetId)">
          <FileAddOutlined /> {{ t.newRequest }}
        </li>
        <li @click="emit('action', 'new-subfolder', targetId)">
          <FolderAddOutlined /> {{ t.newFolder }}
        </li>
        <li @click="emit('action', 'run-folder', targetId)">
          <PlayCircleOutlined /> {{ t.runFolder }}
        </li>
        <li @click="emit('action', 'rename-folder', targetId)">
          <EditOutlined /> {{ t.rename }}
        </li>
        <li class="danger" @click="emit('action', 'delete-folder', targetId)">
          <DeleteOutlined /> {{ t.delete }}
        </li>
      </template>
      <template v-else-if="kind === 'request' && targetId">
        <li @click="emit('action', 'rename-request', targetId)">
          <EditOutlined /> {{ t.rename }}
        </li>
        <li @click="emit('action', 'duplicate-request', targetId)">
          <CopyOutlined /> {{ t.duplicate }}
        </li>
        <li @click="emit('action', 'copy-curl', targetId)">
          <SnippetsOutlined /> {{ t.copyAsCurl }}
        </li>
        <li @click="emit('action', 'copy-fetch', targetId)">
          <CodeOutlined /> {{ t.copyAsFetch }}
        </li>
        <li @click="emit('action', 'export-openapi', targetId)">
          <ExportOutlined /> {{ t.exportOpenApi }}
        </li>
        <li class="danger" @click="emit('action', 'delete-request', targetId)">
          <DeleteOutlined /> {{ t.delete }}
        </li>
      </template>
      <template v-else>
        <li @click="emit('action', 'new-root-request', null)">
          <FileAddOutlined /> {{ t.newRequest }}
        </li>
        <li @click="emit('action', 'new-root-folder', null)">
          <FolderAddOutlined /> {{ t.newFolder }}
        </li>
      </template>
    </ul>
    <div
      v-if="visible"
      class="ctx-backdrop"
      @click="emit('close')"
      @contextmenu.prevent
    />
  </Teleport>
</template>

<style scoped>
.ctx-menu {
  position: fixed;
  z-index: 1000;
  background: var(--bg-base);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-md);
  padding: var(--space-2) 0;
  margin: 0;
  list-style: none;
  min-width: 180px;
  font-size: var(--fs-sm);
}
.ctx-menu li {
  padding: var(--space-3) var(--space-5);
  display: flex;
  align-items: center;
  gap: var(--space-3);
  cursor: pointer;
  color: var(--text-primary);
}
.ctx-menu li:hover {
  background: var(--bg-muted);
}
.ctx-menu li.danger {
  color: var(--status-danger);
}
.ctx-menu li.danger:hover {
  background: var(--status-danger-bg);
}
.ctx-backdrop {
  position: fixed;
  inset: 0;
  z-index: 999;
}
</style>
