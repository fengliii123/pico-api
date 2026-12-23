<script setup lang="ts">
import { computed } from 'vue'
import { Alert, Button as AButton } from 'ant-design-vue'
import {
  WarningFilled,
  GlobalOutlined,
  ApiOutlined,
  SafetyCertificateOutlined,
  ClockCircleOutlined,
  MinusCircleOutlined,
  QuestionCircleOutlined,
  ReloadOutlined
} from '@ant-design/icons-vue'
import type { ResponseState } from '@/stores/response'
import { useI18n } from '@/i18n/useI18n'
import { fmt } from '@/i18n'

const { t } = useI18n()
const props = defineProps<{
  state: Extract<ResponseState, { kind: 'error' }>
  currentUrl: string
}>()

const emit = defineEmits<{ (e: 'retry'): void }>()

// The classified `message` is English (classifyFetchError has no i18n
// context). When the interface language differs, render the localized
// template for the known kinds instead — the English text remains as the
// fallback for 'unknown' and any kind we don't have a key for.
const localizedMessage = computed(() => {
  const e = props.state
  const p = e.params ?? {}
  switch (e.errorKind) {
    case 'cors': return t.value.errCorsMessage
    case 'connect':
      return p.variant === 'remote'
        ? fmt(t.value.errConnectRemote, { host: p.host ?? '' })
        : fmt(t.value.errConnectLocal, { host: p.host ?? '' })
    case 'dns': return fmt(t.value.errDnsMessage, { host: p.host ?? '' })
    case 'tls': return t.value.errTlsMessage
    default: return e.message
  }
})

// The raw TypeError text is only worth showing when it carries information
// the classified message + net:: code don't ("Connection lost", "Invalid
// URL", …). A bare "Failed to fetch" — or a duplicate of the main message —
// is pure noise now that the real cause is displayed above.
const showOriginalError = computed(() => {
  const raw = props.state.originalMessage
  if (!raw) return false
  if (raw === 'Failed to fetch') return false
  return raw !== props.state.message
})

const errorIcon = computed(() => {
  switch (props.state.errorKind) {
    case 'cors': return GlobalOutlined
    case 'dns': return ApiOutlined
    case 'connect': return ApiOutlined
    case 'tls': return SafetyCertificateOutlined
    case 'timeout': return ClockCircleOutlined
    case 'aborted': return MinusCircleOutlined
    default: return QuestionCircleOutlined
  }
})
</script>

<template>
  <div class="response-error">
    <Alert type="error" show-icon :message="localizedMessage">
      <template #icon>
        <component :is="errorIcon" />
      </template>
    </Alert>
    <div v-if="state.netError" class="net-code">
      <span class="net-code-label">{{ t.netErrorCode }}</span>
      <code class="net-code-value">{{ state.netError }}</code>
    </div>
    <div class="error-hints">
      <div v-if="state.errorKind === 'cors'" class="error-hint">
        <strong>{{ t.whyThisHappens }}</strong> {{ t.corsHintDetail }}
        {{ t.corsSpecPrefix }}
        <a
          href="https://www.w3.org/TR/XMLHttpRequest/#the-status-attribute"
          target="_blank"
          rel="noreferrer noopener"
        >{{ t.corsSpecLink }}</a>
        {{ t.corsSpecSuffix }}
        <div class="error-actions">
          <AButton
            v-if="currentUrl"
            size="small"
            type="primary"
            ghost
            :href="currentUrl"
            target="_blank"
            rel="noreferrer noopener"
          >
            {{ t.openUrlNewTab }}
          </AButton>
        </div>
      </div>
      <div v-else-if="state.errorKind === 'dns'" class="error-hint">
        <strong>{{ t.whyThisHappens }}</strong> {{ t.dnsHintDetail }}
      </div>
      <div v-else-if="state.errorKind === 'connect'" class="error-hint">
        <strong>{{ t.whyThisHappens }}</strong> {{ t.connectHintDetail }}
      </div>
      <div v-else-if="state.errorKind === 'tls'" class="error-hint">
        <strong>{{ t.whyThisHappens }}</strong> {{ t.tlsHintDetail }}
      </div>
      <div v-else-if="state.errorKind === 'timeout'" class="error-hint">
        <strong>{{ t.whyThisHappens }}</strong> {{ t.timeoutHintDetail }}
      </div>
      <div v-else-if="state.errorKind === 'aborted'" class="error-hint">
        {{ t.requestCancelled }}
      </div>
      <details v-if="showOriginalError" class="error-detail">
        <summary>{{ t.originalError }}</summary>
        <code>{{ state.originalMessage }}</code>
      </details>
      <div class="error-actions">
        <AButton
          v-if="state.errorKind !== 'aborted'"
          size="small"
          @click="emit('retry')"
        >
          <template #icon><ReloadOutlined /></template>
          {{ t.retry }}
        </AButton>
      </div>
    </div>
  </div>
</template>

<style scoped>
.response-error {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 32px;
  flex-direction: column;
  gap: 12px;
}
.net-code {
  width: 100%;
  max-width: 560px;
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-3) var(--space-4);
  background: var(--bg-muted);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-md);
}
.net-code-label {
  flex: none;
  font-size: var(--fs-xs);
  color: var(--text-tertiary);
}
.net-code-value {
  font-family: 'SF Mono', 'Menlo', monospace;
  font-size: var(--fs-sm);
  font-weight: 600;
  color: var(--status-danger);
  word-break: break-all;
}
.error-hints {
  width: 100%;
  max-width: 560px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.error-hint {
  font-size: var(--fs-sm);
  color: var(--text-secondary);
  line-height: 1.6;
}
.error-hint code {
  background: var(--bg-muted);
  padding: 1px 6px;
  border-radius: var(--radius-base);
  font-family: 'SF Mono', 'Menlo', monospace;
  font-size: var(--fs-xs);
}
.error-actions {
  margin-top: var(--space-3);
}
.error-detail {
  margin-top: var(--space-4);
  font-size: var(--fs-xs);
  color: var(--text-tertiary);
}
.error-detail summary {
  cursor: pointer;
  user-select: none;
}
.error-detail code {
  display: block;
  margin-top: var(--space-2);
  padding: var(--space-3) var(--space-4);
  background: var(--bg-muted);
  border-radius: var(--radius-base);
  font-family: 'SF Mono', 'Menlo', monospace;
  word-break: break-all;
  white-space: pre-wrap;
}
</style>
