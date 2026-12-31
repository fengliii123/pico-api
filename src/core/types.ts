// Global type contracts used across stores, components, and db layer.

import type { ParsedCookie } from './cookies'

// `string & {}` keeps editor autocomplete for the common verbs while
// allowing arbitrary custom methods (PROPFIND, REPORT, …).
export type HttpMethod =
  | 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS'
  | (string & {})

export interface KeyValueRow {
  key: string
  value: string
  enabled: boolean
}

export type BodyMode = 'none' | 'urlencoded' | 'raw' | 'formdata' | 'graphql' | 'binary'
export type RawType = 'json' | 'xml' | 'text'

// A single form-data row: either a text value, or a chosen file. We hold
// the File object in-memory; it is intentionally NOT persisted to IndexedDB
// — when we load a saved request, files come back as empty rows.
export type FormDataRowKind = 'text' | 'file'

export interface FormDataRow {
  key: string
  kind: FormDataRowKind
  enabled: boolean
  // text mode
  value?: string
  // file mode
  file?: File | null
  fileName?: string
  fileSize?: number
  fileType?: string
}

export interface RequestBody {
  mode: BodyMode
  rawType?: RawType
  rawText?: string
  urlencoded?: KeyValueRow[]
  formdata?: FormDataRow[]
  // graphql mode: query text plus the variables object serialized as JSON
  // text (stored as text so the editor round-trips keystroke-for-keystroke).
  graphqlQuery?: string
  graphqlVariables?: string
  // binary mode: a single file sent as raw bytes. Like form-data files, the
  // File object lives in memory only and is NOT persisted to IndexedDB.
  binaryFile?: {
    file?: File | null
    fileName?: string
    fileSize?: number
    fileType?: string
  }
}

export interface Folder {
  id: string
  parentId: string | null
  name: string
  order: number
  createdAt: number
  updatedAt: number
}

export interface SavedRequest {
  id: string
  folderId: string | null
  name: string
  method: HttpMethod
  url: string
  headers: KeyValueRow[]
  params: KeyValueRow[]
  body: RequestBody
  auth: AuthConfig
  scripts: RequestScripts
  settings: RequestSettings
  order: number
  createdAt: number
  updatedAt: number
}

export interface HistoryEntry {
  id: string
  requestId: string | null   // null if ad-hoc
  folderId: string | null
  name: string
  method: HttpMethod
  url: string
  status: number
  time: number               // ms
  size: number               // bytes
  sentAt: number
  // Truncated response body text (16 KB cap) for the history diff view.
  // Absent on old entries and for binary/blocked bodies — the diff shows a
  // "no body recorded" hint for those sides.
  responsePreview?: string
  // Full request state at send time, so clicking the history entry can
  // restore everything — not just method/url/name. Absent on entries
  // recorded before this field existed.
  snapshot?: {
    headers: KeyValueRow[]
    params: KeyValueRow[]
    body: RequestBody
  }
}

// A single key/value entry inside an Environment or Globals.
// `enabled: false` lets the user keep a definition around without it being
// active during interpolation (matches Postman's checkbox semantics).
export interface EnvironmentVariable {
  key: string
  value: string
  enabled: boolean
}

export interface Environment {
  id: string
  name: string               // e.g. "Dev", "Staging", "Prod"
  variables: EnvironmentVariable[]
  order: number
  createdAt: number
  updatedAt: number
}

// Globals are environment-independent constants. Persisted as a singleton
// row in the `globals` IndexedDB store (id = 'singleton').
export interface Globals {
  id: string                 // always 'singleton'
  variables: EnvironmentVariable[]
  updatedAt: number
}

// Authorization types
export type AuthType =
  | 'none'
  | 'apikey'
  | 'bearer'
  | 'basic'
  | 'oauth2'

// API Key can be added to header or query param
export interface ApiKeyAuth {
  type: 'apikey'
  addTo: 'header' | 'query'
  key: string
  value: string
  prefix?: string // e.g. "X-API-Key: {value}" vs just "{value}"
}

export interface BearerAuth {
  type: 'bearer'
  token: string
  prefix?: string // default is "Bearer"
}

export interface BasicAuth {
  type: 'basic'
  username: string
  password: string
}

// OAuth 2.0 client credentials grant (RFC 6749 §4.4). The token is fetched
// automatically before each send; `token` is runtime-only — it is filled by
// the send pipeline and is never persisted.
export interface OAuth2Auth {
  type: 'oauth2'
  tokenUrl: string
  clientId: string
  clientSecret: string
  scope?: string
  token?: string
}

export type AuthConfig = ApiKeyAuth | BearerAuth | BasicAuth | OAuth2Auth | { type: 'none' }

// Per-request settings that control how the request is sent.

export interface RequestSettings {
  /** Request timeout in milliseconds. 0 = no timeout. */
  timeout: number
  /** Whether to follow HTTP redirects (301, 302, 303, 307, 308). */
  followRedirects: boolean
  /** Maximum response body size in MB. 0 = no limit. Bodies larger than
   *  this are truncated (first N MB kept) to keep the renderer responsive
   *  on accidental huge downloads. */
  maxResponseSize: number
}

// pm.* API simulated for pre-request and test scripts.
// Scripts are optional per-request, stored as raw JS strings.

export interface RequestScripts {
  /** JavaScript to run before the request is sent. */
  preRequest: string
  /** JavaScript to run after the response is received. Has access to pm.response. */
  postResponse: string
}

// View-model for the right-hand editor. Independent of SavedRequest so
// unsaved edits can live here without touching IndexedDB.
export interface DraftRequest {
  id: string | null          // null = new unsaved request
  folderId: string | null    // where it would be saved
  name: string
  method: HttpMethod
  url: string
  headers: KeyValueRow[]
  params: KeyValueRow[]
  body: RequestBody
  auth: AuthConfig
  scripts: RequestScripts
  settings: RequestSettings
}

export interface ResponseResult {
  status: number
  statusText: string
  headers: Array<[string, string]>
  body: {
    blob: Blob
    text: string
    size: number
  }
  time: number               // ms
  mime: string
  // Parsed Set-Cookie values, when the request went through the background
  // bridge (foreground fetch can't see Set-Cookie under CORS). Empty if
  // the response had no Set-Cookie headers.
  setCookies?: ParsedCookie[]
  // P3-2: detailed timing breakdown from PerformanceResourceTiming.
  // All values in ms. 0 = not available.
  timing?: {
    dns: number      // domainLookupEnd - domainLookupStart
    connect: number  // connectEnd - connectStart (TCP)
    tls: number      // connectEnd - secureConnectionStart (0 for http://)
    wait: number     // responseStart - requestStart (TTFB)
    receive: number  // responseEnd - responseStart (download)
  }
}

export interface ResponseError {
  message: string
  // UX-1: classified cause. Lets the UI distinguish CORS / DNS / TLS / abort
  // and surface a targeted hint instead of "Network error" for everything.
  //
  // Named `errorKind` (not `kind`) so it doesn't collide with the
  // ResponseState discriminated union's `kind: 'error' | 'idle' | 'loading'
  // | 'success'`.
  errorKind?: 'cors' | 'dns' | 'connect' | 'tls' | 'timeout' | 'aborted' | 'unknown'
  // Dynamic values for the UI's localized message templates (e.g. host).
  // `message` stays the English fallback so non-UI consumers (history,
  // scripts) keep readable text regardless of interface language.
  params?: Record<string, string>
  // Network-layer failure code observed via webRequest (net::ERR_CONNECTION_REFUSED,
  // net::ERR_NAME_NOT_RESOLVED, …). fetch() itself rejects with a bare
  // TypeError; only webRequest sees the precise cause. Absent on the
  // plain-web path (no chrome API) and for successful requests.
  netError?: string
  // The original browser error message, kept around for the advanced
  // details panel (DevTools users want the raw reason).
  originalMessage?: string
  cause?: unknown
}