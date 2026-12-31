// Request execution pipeline: validation → pre-request script →
// normalize → fetch → post-response script → result/error/historise.
//
// Lifted out of RequestEditor.vue so the editor component is just
// view-binding, and so the send() flow can be unit-tested without
// mounting the whole component tree.

import { message } from 'ant-design-vue'
import { useRequestStore, NEW_REQUEST_KEY } from '@/stores/request'
import { useResponseStore } from '@/stores/response'
import { useSettingsStore } from '@/stores/settings'
import { useEnvironmentStore } from '@/stores/environment'
import { normalize, execute, executeStreaming, type NormalizedRequest, type StreamChunkHandler } from '@/core/http'
import { findUnresolvedVariables, buildLookup } from '@/core/variables'
import { withOauth2Token, OAuthTokenError } from '@/core/oauth'
import { runScript, type TestResult, type VariableChange, type PmApi } from '@/core/scripts/vm'
import { history as historyDb } from '@/db'
import { uid } from '@/utils/id'
import { deepClone } from '@/utils/clone'
import { defaultRequestSettings, applyGlobalSettingDefaults } from '@/core/defaults'
import type { SendRequestExecutor } from '@/core/scripts/vm'
import type { DraftRequest, EnvironmentVariable, HistoryEntry, ResponseResult } from '@/core/types'
import { useI18n } from '@/i18n/useI18n'
import { fmt } from '@/i18n'
import { recordSuccessfulSend, showRatingPromptIfDue } from '@/utils/ratingPrompt'

// Shared across composable instances so Cancel from the toolbar always
// reaches the one in-flight HTTP request.
let inflightAbort: AbortController | null = null

// Replay in-sandbox variable writes onto the persisted variables array.
// We rebuild from scratch each time so the store ends up with a single
// coherent array (no duplicate keys from re-adding, no stale entries).
function nextVariablesArray(
  current: EnvironmentVariable[],
  changes: VariableChange[]
): EnvironmentVariable[] {
  const next = current.map(v => ({ ...v }))
  for (const c of changes) {
    const idx = next.findIndex(v => v.key === c.key)
    if (c.op === 'set') {
      const value = c.value ?? ''
      if (idx >= 0) {
        // Preserve the existing `enabled` flag — users who disabled a
        // variable in the panel shouldn't get it re-enabled by a script.
        next[idx] = { ...next[idx]!, key: c.key, value }
      } else {
        // Newly created by the script: default to enabled so the next
        // request can reference it. Postman behaves the same way.
        next.push({ key: c.key, value, enabled: true })
      }
    } else {
      // op === 'unset'
      if (idx >= 0) next.splice(idx, 1)
    }
  }
  return next
}

// Overlay request-scoped local variables (pm.variables.set from the
// pre-request script) onto the active environment variables. Local values
// must resolve in the request URL/headers/body but are never persisted.
function withLocalVars(
  base: EnvironmentVariable[],
  changes: VariableChange[]
): EnvironmentVariable[] {
  const local = changes.filter(c => c.scope === 'local')
  if (local.length === 0) return base
  return nextVariablesArray(base, local)
}

function requestPatchFromScriptResult(
  after: PmApi['request'],
  before: NormalizedRequest
): Partial<NormalizedRequest> | null {
  const patch: Partial<NormalizedRequest> = {}
  if (after.url !== before.url) patch.url = after.url
  if (after.method.toUpperCase() !== before.method) {
    patch.method = after.method.toUpperCase()
  }
  if (JSON.stringify(after.headers) !== JSON.stringify(before.headers)) {
    patch.headers = { ...after.headers }
  }
  const scriptBody = after.body
  let bodyChanged = false
  if (typeof before.body === 'string') {
    bodyChanged = scriptBody !== before.body
  } else if (before.body == null) {
    bodyChanged = scriptBody !== undefined && scriptBody !== ''
  } else {
    bodyChanged = scriptBody !== undefined
  }
  if (bodyChanged) patch.body = scriptBody
  return Object.keys(patch).length > 0 ? patch : null
}

export function useRequestExecution() {
  const { t } = useI18n()
  const reqStore = useRequestStore()
  const resStore = useResponseStore()
  const envStore = useEnvironmentStore()
  const settingsStore = useSettingsStore()

  function assertHttpUrl(url: string, label: string): string | null {
    try {
      const u = new URL(url)
      if (!/^https?:$/.test(u.protocol)) {
        return fmt(t.value.errUnsupportedProtocol, { label, protocol: u.protocol })
      }
      if (!u.hostname) return fmt(t.value.errEmptyHostname, { label })
      return null
    } catch (e: any) {
      return fmt(t.value.errUrlParse, { label, message: e?.message ?? t.value.errCouldNotParseUrl })
    }
  }

  // Persist script-driven variable writes back to the env / globals
  // stores. This is what makes "post-response script sets the token,
  // next request reads it" work — without it the in-sandbox writes
  // would only live for the duration of the script run.
  async function persistVarChanges(changes: VariableChange[]): Promise<void> {
    if (changes.length === 0) return

    const envChanges = changes.filter(c => c.scope === 'environment')
    const globalsChanges = changes.filter(c => c.scope === 'globals')

    if (envChanges.length && envStore.activeEnvironmentId) {
      const envId = envStore.activeEnvironmentId
      const current = envStore.activeEnvironment?.variables ?? []
      const next = nextVariablesArray(current, envChanges)
      await envStore.updateEnvironmentVariables(envId, next)
    }

    if (globalsChanges.length) {
      const current = envStore.globals.variables
      const next = nextVariablesArray(current, globalsChanges)
      await envStore.updateGlobals(next)
    }
  }

  // Executor factory handed to pm.sendRequest: a plain GET through the same
  // normalize/execute pipeline the Send button uses, so it respects the
  // extension bridge (no CORS) and dev-mode direct fetch alike. Cookie
  // forwarding follows the same setting as the main request. The signal is
  // bound per-send (closure) — a shared mutable signal would let a newer
  // send hijack or kill an older send's still-running sub-requests.
  function makeSendRequestExecutor(signal: AbortSignal | null): SendRequestExecutor {
    return async (url) => {
      const normalized = normalize({
        id: null,
        folderId: null,
        name: 'pm.sendRequest',
        method: 'GET',
        url,
        headers: [],
        params: [],
        body: { mode: 'none' },
        auth: { type: 'none' },
        scripts: { preRequest: '', postResponse: '' },
        settings: defaultRequestSettings()
      } as DraftRequest)
      const res = await execute(normalized, {
        signal: signal ?? undefined,
        sendBrowserCookies: settingsStore.sendBrowserCookies
      })
      const headers: Record<string, string> = {}
      for (const [k, v] of res.headers) headers[k.toLowerCase()] = v
      return {
        status: res.status,
        statusText: res.statusText,
        headers,
        bodyText: res.body.text,
        time: res.time,
        size: res.body.size
      }
    }
  }

  // Shared ScriptRunContext assembly for both script phases.
  function scriptContext(normalized: NormalizedRequest, response: ResponseResult | null, sendRequest: SendRequestExecutor) {
    return {
      requestUrl: normalized.url,
      requestMethod: normalized.method,
      requestHeaders: normalized.headers,
      requestBody: normalized.body as string | undefined,
      response,
      envVars: envStore.activeVariables,
      globals: envStore.globals.variables,
      sendRequest
    }
  }

  // Run the pre-request script. Returns the captured logs and a flag
  // indicating whether the script wrote any variables (caller must
  // re-normalize + re-validate the URL when this is true). Variable
  // writes are persisted here as a side effect (environment/globals
  // scopes); local scope is replayed by the caller via withLocalVars.
  async function runPreRequest(
    script: string,
    normalized: NormalizedRequest,
    sendRequest: SendRequestExecutor
  ): Promise<{ logs: string[]; renormalize: boolean; requestPatch: Partial<NormalizedRequest> | null; varChanges: VariableChange[] }> {
    if (!script) return { logs: [], renormalize: false, requestPatch: null, varChanges: [] }
    const result = await runScript(script, scriptContext(normalized, null, sendRequest))
    await persistVarChanges(result.varChanges)
    return {
      logs: result.logs,
      renormalize: result.varChanges.length > 0,
      requestPatch: requestPatchFromScriptResult(result.request, normalized),
      varChanges: result.varChanges
    }
  }

  // Run the post-response script. Caller passes the response (or null
  // when running on the error path — Postman runs post-response even
  // on failures so users can record error metadata).
  async function runPostResponse(
    script: string,
    normalized: NormalizedRequest,
    response: ResponseResult | null,
    sendRequest: SendRequestExecutor
  ): Promise<{ logs: string[]; testResults: TestResult[] }> {
    if (!script) return { logs: [], testResults: [] }
    const result = await runScript(script, scriptContext(normalized, response, sendRequest))
    return { logs: result.logs, testResults: result.tests }
  }

  // Error path: still run the post-response script (Postman parity —
  // users may assert on failure states). Script failures are swallowed
  // so they never mask the original request error.
  async function runPostResponseOnError(
    script: string,
    normalized: NormalizedRequest,
    sendRequest: SendRequestExecutor
  ): Promise<{ logs: string[]; testResults: TestResult[] }> {
    if (!script) return { logs: [], testResults: [] }
    try {
      return await runPostResponse(script, normalized, null, sendRequest)
    } catch {
      return { logs: [], testResults: [] }
    }
  }

  async function recordHistory(
    d: DraftRequest,
    status: number,
    time: number,
    size: number,
    responsePreview?: string
  ) {
    if (!settingsStore.autoSaveHistory) return
    const entry: HistoryEntry = {
      id: uid(),
      requestId: d.id,
      folderId: d.folderId,
      name: d.name || '(unnamed)',
      method: d.method,
      url: d.url,
      status,
      time,
      size,
      sentAt: Date.now(),
      // 16 KB cap — enough context for the diff view without ballooning
      // the 500-entry history store.
      responsePreview: responsePreview ? responsePreview.slice(0, 16 * 1024) : undefined,
      // Snapshot the request so the history panel can restore the full
      // state (headers/params/body), not just method/url/name.
      snapshot: {
        headers: deepClone(d.headers),
        params: deepClone(d.params),
        body: deepClone(d.body)
      }
    }
    await historyDb.add(entry)
  }

  async function send() {
    const t0 = Date.now()
    const draft = reqStore.draft
    if (!draft.url) {
      message.warning(t.value.enterUrl)
      return
    }

    // A new Send cancels any previous in-flight request.
    inflightAbort?.abort()
    inflightAbort = new AbortController()
    const { signal } = inflightAbort

    // Pin the response slot for the whole send: if the user switches to
    // another request while this one is in flight, the result must still
    // land in THIS request's cache — not whatever is active when it returns.
    const slotKey = draft.id ?? NEW_REQUEST_KEY
    const sendRequest = makeSendRequestExecutor(signal)
    // Same pinning for history: record the draft AS SENT, not whatever is
    // loaded in the editor when the response eventually lands.
    const sentDraft = draft

    // OAuth 2.0 client credentials: fetch a fresh access token before the
    // request goes out so normalize() can inject it as Bearer. The token is
    // runtime-only — sentDraft (history/persistence) keeps the original.
    let effDraft = draft
    if (draft.auth?.type === 'oauth2') {
      try {
        effDraft = await withOauth2Token(
          draft,
          buildLookup(envStore.activeVariables, envStore.globals.variables),
          { signal }
        )
      } catch (e: any) {
        const detail =
          e instanceof OAuthTokenError && e.message === 'missing-fields'
            ? t.value.oauthTokenMissing
            : e?.message ?? e ?? 'unknown'
        resStore.setError({
          message: fmt(t.value.oauthTokenFailed, { detail }),
          errorKind: 'unknown'
        }, undefined, undefined, slotKey)
        return
      }
    }

    // Per-request 0 values inherit the global defaults (see Settings → 行为).
    effDraft = {
      ...effDraft,
      settings: applyGlobalSettingDefaults(effDraft.settings, {
        timeoutMs: settingsStore.defaultTimeoutMs,
        maxResponseSizeMb: settingsStore.defaultMaxResponseSizeMb
      })
    }

    // Pre-validate URL before scripts run (so scripts don't modify an
    // invalid URL). Variables are NOT fully checked yet — the pre-request
    // script may define variables the URL references (e.g. a timestamp),
    // so the unresolved-variable gate runs after the script below.
    let normalized: NormalizedRequest
    try {
      normalized = normalize(effDraft, envStore.activeVariables, envStore.globals.variables)
    } catch (e: any) {
      resStore.setError({
        message: fmt(t.value.errInvalidRequest, { message: e?.message ?? t.value.errCouldNotNormalize }),
        errorKind: 'connect'
      }, undefined, undefined, slotKey)
      return
    }

    const validateNormalizedUrl = (label: string): boolean => {
      const err = assertHttpUrl(normalized.url, label)
      if (err) {
        resStore.setError({ message: err, errorKind: 'connect' }, undefined, undefined, slotKey)
        return false
      }
      return true
    }
    if (!validateNormalizedUrl('URL')) return

    try {
      const preRequest = await runPreRequest(draft.scripts?.preRequest ?? '', normalized, sendRequest)
      const activeWithLocal = withLocalVars(envStore.activeVariables, preRequest.varChanges)
      if (preRequest.renormalize) {
        normalized = normalize(draft, activeWithLocal, envStore.globals.variables)
        if (!validateNormalizedUrl('Pre-request script produced an invalid URL')) return
      }
      if (preRequest.requestPatch) {
        normalized = { ...normalized, ...preRequest.requestPatch }
        if (preRequest.requestPatch.url && !validateNormalizedUrl('Pre-request script produced an invalid URL')) {
          return
        }
      }

      // Catch unresolved {{var}} placeholders BEFORE we hit the network —
      // after the pre-request script so variables it defines (environment
      // OR local pm.variables.set) are accepted. Without this check, the
      // request would silently go out with `{{baseUrl}}` in the URL.
      const unresolved = findUnresolvedVariables(
        draft,
        activeWithLocal,
        envStore.globals.variables
      )
      if (unresolved.length > 0) {
        const names = unresolved.map(n => `{{${n}}}`).join(', ')
        const envName = envStore.activeEnvironment?.name ?? t.value.errNoEnvironment
        resStore.setError({
          message: fmt(t.value.errUnresolvedVariables, { names, envName }),
          errorKind: 'connect'
        }, undefined, undefined, slotKey)
        return
      }

      // Header keys keep the user's casing (processHeaders doesn't
      // normalize), so the Accept lookup must be case-insensitive.
      const acceptValue =
        Object.entries(normalized.headers).find(([k]) => k.toLowerCase() === 'accept')?.[1] ?? ''
      resStore.setStreaming(acceptValue, slotKey)

      const onChunk: StreamChunkHandler = (text) => {
        resStore.appendStreamChunk(text, slotKey)
      }

      const result = await executeStreaming(normalized, {
        sendBrowserCookies: settingsStore.sendBrowserCookies,
        signal,
        onChunk
      })

      const post = await runPostResponse(draft.scripts?.postResponse ?? '', normalized, result, sendRequest)

      // Use server-reported streaming flag
      if (result.isStreaming) {
        resStore.finishStreaming(result, post.testResults, { preRequest: preRequest.logs, postResponse: post.logs }, slotKey)
      } else {
        resStore.setResult(result, post.testResults, { preRequest: preRequest.logs, postResponse: post.logs }, slotKey)
      }
      await recordHistory(sentDraft, result.status, result.time, result.body.size, result.body.text)

      // One-time rating prompt after enough successful sends.
      recordSuccessfulSend()
      showRatingPromptIfDue()
    } catch (e: any) {
      if (e?.errorKind === 'aborted' || signal.aborted) {
        resStore.setError({ message: t.value.requestCancelled, errorKind: 'aborted' }, undefined, undefined, slotKey)
        return
      }
      const { logs: postLogs, testResults } =
        await runPostResponseOnError(draft.scripts?.postResponse ?? '', normalized, sendRequest)

      // Forward whatever shape we got so the panel can render the
      // right hint. The http layer rejects with a few bare English
      // fallbacks (timeout / Connection lost / Unknown error / not
      // streamable) that carry no useful errorKind — localize here.
      if (e?.errorKind) {
        const bareFallbacks: Record<string, string> = {
          'Connection lost': t.value.errConnectionLost,
          'Unknown error': t.value.errUnknownError,
          'Response body is not streamable': t.value.errNotStreamable
        }
        const localized =
          typeof e.message === 'string' && bareFallbacks[e.message]
            ? { ...e, message: bareFallbacks[e.message] }
            : e
        const err = e.errorKind === 'timeout' ? { ...e, message: t.value.errTimeout } : localized
        resStore.setError(err, testResults, { preRequest: [], postResponse: postLogs }, slotKey)
      } else {
        resStore.setError({ message: e?.message ?? t.value.errRequestFailed, errorKind: 'unknown' }, testResults, { preRequest: [], postResponse: postLogs }, slotKey)
      }
      // Failed requests belong in history too — debugging a flaky endpoint
      // means finding the attempts that errored, not just the successes.
      // status 0 marks "no HTTP response" (network / timeout failure).
      await recordHistory(sentDraft, 0, Date.now() - t0, 0)
    } finally {
      if (inflightAbort?.signal === signal) inflightAbort = null
    }
  }

  function cancel() {
    inflightAbort?.abort()
  }

  return { send, cancel, runPreRequest, runPostResponse, persistVarChanges }
}
