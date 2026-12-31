// Variable interpolation for {{var}}. Lookup: active env → globals; unknown keys stay literal.

import type { DraftRequest, EnvironmentVariable, KeyValueRow, FormDataRow } from './types'

// Match {{ key }} allowing inner whitespace. Key itself is permissive but
// cannot contain '}'. Non-greedy to avoid runaway matches in pathological
// strings.
const VAR_PATTERN = /\{\{\s*([^}]+?)\s*\}\}/g

// Field-level dynamic variables (Postman muscle memory): resolvable
// directly inside URL / headers / body. Evaluated at send time, so every
// send produces fresh values. They intentionally CANNOT be shadowed by a
// user variable of the same name — the dynamic resolver wins first.
const UUID_TEMPLATE = 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'

function randomUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return UUID_TEMPLATE.replace(/[xy]/g, c => {
    const r = Math.random() * 16 | 0
    return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16)
  })
}

// Postman's {{$timestamp}} is UNIX epoch seconds. Returns undefined for
// non-dynamic keys so callers can fall through to scope lookup.
export function resolveDynamicVariable(key: string): string | undefined {
  switch (key) {
    case '$guid':
    case '$randomUUID':
      return randomUuid()
    case '$timestamp':
      return String(Math.floor(Date.now() / 1000))
    case '$timestampMs':
      return String(Date.now())
    case '$randomInt':
      return String(Math.floor(Math.random() * 1000))
    case '$isoTimestamp':
      return new Date().toISOString()
    case '$randomBoolean':
      return Math.random() < 0.5 ? 'true' : 'false'
    case '$randomFirstName':
      return pick(RANDOM_FIRST_NAMES)
    case '$randomLastName':
      return pick(RANDOM_LAST_NAMES)
    case '$randomFullName':
      return `${pick(RANDOM_FIRST_NAMES)} ${pick(RANDOM_LAST_NAMES)}`
    case '$randomEmail': {
      // Emails must be ASCII: strip accents like ü that slip in from the
      // name pools instead of emitting an invalid address.
      const local = `${pick(RANDOM_FIRST_NAMES)}.${pick(RANDOM_LAST_NAMES)}`
        .toLowerCase()
        .replace(/[^a-z.]/g, '')
      return `${local}@example.com`
    }
    case '$randomCity':
      return pick(RANDOM_CITIES)
    case '$randomCountry':
      return pick(RANDOM_COUNTRIES)
    default:
      return undefined
  }
}

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)]!
}

// Small hand-rolled pools — enough variety for test payloads without a
// data-file dependency.
const RANDOM_FIRST_NAMES = ['James', 'Mary', 'Wei', 'Sofia', 'Liam', 'Aiko', 'Noah', 'Emma', 'Raj', 'Lucia'] as const
const RANDOM_LAST_NAMES = ['Smith', 'Chen', 'Garcia', 'Tanaka', 'Müller', 'Patel', 'Dubois', 'Rossi', 'Okafor', 'Kim'] as const
const RANDOM_CITIES = ['Shanghai', 'Berlin', 'Toronto', 'Osaka', 'Sydney', 'Mumbai', 'Lisbon', 'Chicago'] as const
const RANDOM_COUNTRIES = ['China', 'Germany', 'Canada', 'Japan', 'Australia', 'India', 'Portugal', 'United States'] as const

export function isDynamicVariable(key: string): boolean {
  return resolveDynamicVariable(key) !== undefined
}

// Exported for callers that interpolate outside the request pipeline
// (e.g. OAuth auth fields, which applyVariables does not touch).
export function buildLookup(env: EnvironmentVariable[], globals: EnvironmentVariable[]): Map<string, string> {
  // Insert globals first, then environment — environment entries overwrite
  // same-key globals (Map preserves insertion order, last set wins).
  const m = new Map<string, string>()
  for (const v of globals) {
    if (v.enabled && v.key) m.set(v.key, v.value)
  }
  for (const v of env) {
    if (v.enabled && v.key) m.set(v.key, v.value)
  }
  return m
}

export function interpolate(text: string, lookup: Map<string, string>): string {
  if (!text || !text.includes('{{')) return text
  return text.replace(VAR_PATTERN, (full, key: string) => {
    const dynamic = resolveDynamicVariable(key)
    if (dynamic !== undefined) return dynamic
    return lookup.has(key) ? lookup.get(key)! : full
  })
}

// Apply interpolation to every field of a DraftRequest that can contain
// {{var}}. Returns a NEW DraftRequest; the input is not mutated.
//
// Note: form-data file rows are skipped — file metadata (name, size, type)
// is browser-controlled, not user-typed. Only the row's `key` and text
// `value` are interpolated.
export function applyVariables(
  req: DraftRequest,
  env: EnvironmentVariable[],
  globals: EnvironmentVariable[]
): DraftRequest {
  const lookup = buildLookup(env, globals)
  // If there's nothing to look up, skip the deep-clone entirely — unless a
  // dynamic variable ({{$timestamp}} …) is present: those resolve without
  // any lookup entry and must not be short-circuited.
  if (lookup.size === 0 && !hasDynamicPlaceholder(req)) return req

  const interpKV = (rows: KeyValueRow[]): KeyValueRow[] =>
    rows.map(r => ({
      ...r,
      key: interpolate(r.key, lookup),
      value: interpolate(r.value, lookup)
    }))

  const interpForm = (rows: FormDataRow[]): FormDataRow[] =>
    rows.map(r => ({
      ...r,
      key: interpolate(r.key, lookup),
      value: r.value !== undefined ? interpolate(r.value, lookup) : r.value
    }))

  const next: DraftRequest = {
    ...req,
    url: interpolate(req.url, lookup),
    params: interpKV(req.params),
    headers: interpKV(req.headers)
  }

  if (req.body) {
    const b = req.body
    next.body = {
      ...b,
      rawText: b.rawText !== undefined ? interpolate(b.rawText, lookup) : b.rawText,
      urlencoded: b.urlencoded ? interpKV(b.urlencoded) : b.urlencoded,
      formdata: b.formdata ? interpForm(b.formdata) : b.formdata,
      graphqlQuery: b.graphqlQuery !== undefined ? interpolate(b.graphqlQuery, lookup) : b.graphqlQuery,
      graphqlVariables: b.graphqlVariables !== undefined ? interpolate(b.graphqlVariables, lookup) : b.graphqlVariables
    }
  }

  return next
}

const DYNAMIC_PATTERN = /\{\{\s*\$[\w]+\s*\}\}/

function hasDynamicPlaceholder(req: DraftRequest): boolean {
  const scan = (s: string | undefined) => !!s && DYNAMIC_PATTERN.test(s)
  if (scan(req.url)) return true
  if (req.headers.some(r => scan(r.key) || scan(r.value))) return true
  if (req.params.some(r => scan(r.key) || scan(r.value))) return true
  if (req.body) {
    if (scan(req.body.rawText)) return true
    if (scan(req.body.graphqlQuery)) return true
    if (scan(req.body.graphqlVariables)) return true
    if (req.body.urlencoded?.some(r => scan(r.key) || scan(r.value))) return true
    if (req.body.formdata?.some(r => scan(r.key) || scan(r.value))) return true
  }
  return false
}

// Find every {{...}} placeholder across a draft that isn't in the lookup
// (active env ∪ globals, both filtered by enabled+key). Returns a
// deduplicated, insertion-ordered list of placeholder names.
//
// Used by RequestEditor.send() to surface a helpful error when the user
// types `{{baseUrl}}` but hasn't activated / defined the variable —
// without this check the request would silently go out with the literal
// placeholder text in the URL, which is hard to debug after the fact.
export function findUnresolvedVariables(
  req: DraftRequest,
  env: EnvironmentVariable[],
  globals: EnvironmentVariable[]
): string[] {
  const lookup = buildLookup(env, globals)
  const seen = new Set<string>()
  const out: string[] = []

  const scan = (s: string | undefined) => {
    if (!s) return
    for (const m of s.matchAll(VAR_PATTERN)) {
      const k = m[1]!.trim()
      if (!seen.has(k) && !lookup.has(k) && !isDynamicVariable(k)) {
        seen.add(k)
        out.push(k)
      }
    }
  }

  scan(req.url)
  for (const r of req.headers) { scan(r.key); scan(r.value) }
  for (const p of req.params)  { scan(p.key); scan(p.value) }
  if (req.body) {
    const b = req.body
    scan(b.rawText)
    scan(b.graphqlQuery)
    scan(b.graphqlVariables)
    if (b.urlencoded) for (const r of b.urlencoded) { scan(r.key); scan(r.value) }
    if (b.formdata) for (const r of b.formdata) { scan(r.key); scan(r.value) }
  }
  return out
}
