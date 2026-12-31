<script setup lang="ts">
import { computed, ref } from 'vue'
import { Select, Input, Radio, Button, message } from 'ant-design-vue'
import type { AuthConfig, AuthType } from '@/core/types'
import { useI18n } from '@/i18n/useI18n'
import { fmt } from '@/i18n'
import { buildLookup, interpolate } from '@/core/variables'
import { fetchAccessToken } from '@/core/oauth'
import { useEnvironmentStore } from '@/stores/environment'

const { t } = useI18n()
const props = defineProps<{
  modelValue: AuthConfig
}>()

const emit = defineEmits<{
  (e: 'update:modelValue', v: AuthConfig): void
}>()

const authType = computed({
  get: () => props.modelValue.type,
  set: (type: AuthType) => {
    let next: AuthConfig
    if (type === 'apikey') {
      next = { type, addTo: 'header', key: '', value: '' }
    } else if (type === 'bearer') {
      next = { type, token: '' }
    } else if (type === 'basic') {
      next = { type, username: '', password: '' }
    } else if (type === 'oauth2') {
      next = { type, tokenUrl: '', clientId: '', clientSecret: '', scope: '' }
    } else {
      next = { type }
    }
    emit('update:modelValue', next)
  }
})

function onAuthTypeChange(value: any) {
  authType.value = String(value ?? 'none') as AuthType
}

const authOptions = computed(() => [
  { value: 'none', label: t.value.authNoAuth },
  { value: 'apikey', label: t.value.authApiKey },
  { value: 'bearer', label: t.value.authBearerToken },
  { value: 'basic', label: t.value.authBasicAuth },
  { value: 'oauth2', label: t.value.authOauth2 }
])

const apikey = computed(() => props.modelValue.type === 'apikey' ? props.modelValue : null)
const bearer = computed(() => props.modelValue.type === 'bearer' ? props.modelValue : null)
const basic = computed(() => props.modelValue.type === 'basic' ? props.modelValue : null)
const oauth2 = computed(() => props.modelValue.type === 'oauth2' ? props.modelValue : null)

function updateApikey(key: string, value: string, addTo?: 'header' | 'query', prefix?: string) {
  emit('update:modelValue', { type: 'apikey', key, value, addTo: addTo ?? 'header', prefix })
}

function updateBearer(token: string, prefix?: string) {
  emit('update:modelValue', { type: 'bearer', token, prefix })
}

function updateOauth2(field: 'tokenUrl' | 'clientId' | 'clientSecret' | 'scope', value: string) {
  const a = oauth2.value
  if (!a) return
  emit('update:modelValue', { ...a, [field]: value })
}

// Live probe against the token endpoint (bypasses the send-time cache via
// fetchAccessToken directly). Values interpolate env/globals like a real
// send does.
const testing = ref(false)
async function testToken() {
  const a = oauth2.value
  if (!a || testing.value) return
  const env = useEnvironmentStore()
  const lookup = buildLookup(env.activeVariables, env.globals.variables)
  const creds = {
    tokenUrl: interpolate(a.tokenUrl ?? '', lookup),
    clientId: interpolate(a.clientId ?? '', lookup),
    clientSecret: interpolate(a.clientSecret ?? '', lookup),
    scope: interpolate(a.scope ?? '', lookup)
  }
  if (!creds.tokenUrl || !creds.clientId || !creds.clientSecret) {
    message.warning(t.value.oauthTokenMissing)
    return
  }
  testing.value = true
  try {
    const { expiresIn } = await fetchAccessToken(creds)
    message.success(fmt(t.value.oauthTokenOk, { expires: String(expiresIn) }))
  } catch (e: any) {
    message.error(fmt(t.value.oauthTokenFailed, { detail: e?.message ?? e ?? 'unknown' }))
  } finally {
    testing.value = false
  }
}

function updateBasic(username: string, password: string) {
  emit('update:modelValue', { type: 'basic', username, password })
}
</script>

<template>
  <div class="auth-editor">
    <div class="auth-type-row">
      <label class="auth-label">{{ t.authTypeLabel }}</label>
      <Select
        :value="authType"
        :options="authOptions"
        class="auth-type-select"
        @change="onAuthTypeChange"
      />
    </div>

    <div v-if="authType === 'none'" class="auth-hint">
      <p>{{ t.authNoAuthorizationHint }}</p>
    </div>

    <div v-else-if="authType === 'apikey'" class="auth-form">
      <div class="auth-field">
        <label class="auth-field-label">{{ t.authAddTo }}</label>
        <Radio.Group
          :value="apikey?.addTo ?? 'header'"
          @change="(e: any) => updateApikey(apikey?.key ?? '', apikey?.value ?? '', e.target.value, apikey?.prefix)"
        >
          <Radio.Button value="header">{{ t.authHeader }}</Radio.Button>
          <Radio.Button value="query">{{ t.authQueryParams }}</Radio.Button>
        </Radio.Group>
      </div>
      <div class="auth-field">
        <label class="auth-field-label">{{ t.key }}</label>
        <Input
          :value="apikey?.key ?? ''"
          placeholder="X-API-Key"
          @update:value="(v: string) => updateApikey(v, apikey?.value ?? '', apikey?.addTo, apikey?.prefix)"
        />
      </div>
      <div class="auth-field">
        <label class="auth-field-label">{{ t.value }}</label>
        <Input
          :value="apikey?.value ?? ''"
          placeholder="your-api-key"
          @update:value="(v: string) => updateApikey(apikey?.key ?? '', v, apikey?.addTo, apikey?.prefix)"
        />
      </div>
      <div class="auth-field">
        <label class="auth-field-label">{{ t.authPrefix }} <span class="auth-optional">{{ t.authPrefixOptional }}</span></label>
        <Input
          :value="apikey?.prefix ?? ''"
          :placeholder="t.authPrefixExample"
          @update:value="(v: string) => updateApikey(apikey?.key ?? '', apikey?.value ?? '', apikey?.addTo, v)"
        />
      </div>
    </div>

    <div v-else-if="authType === 'bearer'" class="auth-form">
      <div class="auth-field">
        <label class="auth-field-label">{{ t.authToken }}</label>
        <Input
          :value="bearer?.token ?? ''"
          placeholder="your-bearer-token"
          @update:value="(v: string) => updateBearer(v, bearer?.prefix)"
        />
      </div>
      <div class="auth-field">
        <label class="auth-field-label">{{ t.authPrefix }} <span class="auth-optional">{{ t.authPrefixOptional }}</span></label>
        <Input
          :value="bearer?.prefix ?? ''"
          :placeholder="t.authBearerDefault"
          @update:value="(v: string) => updateBearer(bearer?.token ?? '', v)"
        />
      </div>
      <p class="auth-hint-inline">{{ t.authTokenSentAs }} <code>Authorization: {{ bearer?.prefix || 'Bearer' }} &#123;&#123;token&#125;&#125;</code></p>
    </div>

    <div v-else-if="authType === 'basic'" class="auth-form">
      <div class="auth-field">
        <label class="auth-field-label">{{ t.authUsername }}</label>
        <Input
          :value="basic?.username ?? ''"
          :placeholder="t.authUsername"
          @update:value="(v: string) => updateBasic(v, basic?.password ?? '')"
        />
      </div>
      <div class="auth-field">
        <label class="auth-field-label">{{ t.authPassword }}</label>
        <Input.Password
          :value="basic?.password ?? ''"
          :placeholder="t.authPassword"
          @update:value="(v: string) => updateBasic(basic?.username ?? '', v)"
        />
      </div>
      <p class="auth-hint-inline">{{ t.authBasicSentAs }} <code>Authorization: Basic &#123;base64(username:password)&#125;</code></p>
    </div>

    <div v-else-if="authType === 'oauth2'" class="auth-form">
      <p class="auth-hint-inline">{{ t.oauthGrantHint }}</p>
      <div class="auth-field">
        <label class="auth-field-label">{{ t.oauthTokenUrl }}</label>
        <Input
          :value="oauth2?.tokenUrl ?? ''"
          :placeholder="t.oauthTokenUrl"
          @update:value="(v: string) => updateOauth2('tokenUrl', v)"
        />
      </div>
      <div class="auth-field">
        <label class="auth-field-label">{{ t.oauthClientId }}</label>
        <Input
          :value="oauth2?.clientId ?? ''"
          :placeholder="t.oauthClientId"
          @update:value="(v: string) => updateOauth2('clientId', v)"
        />
      </div>
      <div class="auth-field">
        <label class="auth-field-label">{{ t.oauthClientSecret }}</label>
        <Input.Password
          :value="oauth2?.clientSecret ?? ''"
          :placeholder="t.oauthClientSecret"
          @update:value="(v: string) => updateOauth2('clientSecret', v)"
        />
      </div>
      <div class="auth-field">
        <label class="auth-field-label">{{ t.oauthScope }} <span class="auth-optional">{{ t.optional }}</span></label>
        <Input
          :value="oauth2?.scope ?? ''"
          placeholder="read write"
          @update:value="(v: string) => updateOauth2('scope', v)"
        />
      </div>
      <div class="auth-oauth-actions">
        <Button size="small" :loading="testing" @click="testToken">
          {{ t.oauthFetchToken }}
        </Button>
        <span class="auth-hint-inline">{{ t.oauthSendNote }}</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.auth-editor {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
}

.auth-type-row {
  display: flex;
  align-items: center;
  gap: var(--space-5);
}

.auth-label {
  font-size: var(--fs-base);
  font-weight: var(--fw-medium);
  color: var(--text-secondary);
  flex: 0 0 auto;
}

.auth-type-select {
  width: 200px;
}

.auth-form {
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
  padding: var(--space-6);
  background: var(--bg-subtle);
  border-radius: var(--radius-lg);
  border: 1px solid var(--border-base);
}

.auth-field {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.auth-field-label {
  font-size: var(--fs-sm);
  font-weight: var(--fw-medium);
  color: var(--text-secondary);
}

.auth-optional {
  font-weight: var(--fw-regular);
  color: var(--text-tertiary);
}

.auth-hint {
  padding: var(--space-6);
  background: var(--bg-subtle);
  border-radius: var(--radius-lg);
  border: 1px solid var(--border-base);
  color: var(--text-secondary);
  font-size: var(--fs-base);
}

.auth-hint p {
  margin: 0;
}

.auth-hint-inline {
  margin: var(--space-2) 0 0;
  font-size: var(--fs-sm);
  color: var(--text-tertiary);
}

.auth-hint-inline code {
  background: var(--bg-muted);
  padding: var(--space-1) var(--space-3);
  border-radius: var(--radius-base);
  font-family: 'SF Mono', 'Menlo', monospace;
  font-size: var(--fs-xs);
}

.auth-oauth-actions {
  display: flex;
  align-items: center;
  gap: var(--space-4);
}

.auth-oauth-actions .auth-hint-inline {
  margin: 0;
}
</style>
