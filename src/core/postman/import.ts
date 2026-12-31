// Postman Collection v2.1/v2.0 → our ImportedOperation-like structure.
//
// Shape mirrors core/openapi/import's parseOpenApi result so the import
// modal handles both formats with the same folder-creation / dedupe /
// preview machinery: each request carries `tag` = its full folder path
// ('/'-separated), and folders whose items were all absent still surface
// via `tagOnlyFolders` (not currently produced by Postman files — every
// folder comes with its item array — but kept for symmetry).
//
// Tolerances: `url` may be a string or the structured {raw, query} form;
// body may be raw/urlencoded/formdata (file src maps to a file row
// placeholder); auth blocks map back to our auth config when recognizable.

import type { DraftRequest, KeyValueRow, RequestBody } from '@/core/types'
import { defaultRequestSettings } from '@/core/defaults'

export interface PostmanImportResult {
  requests: DraftRequest[]
  operations: Array<{ request: DraftRequest; tag: string }>
  warnings: string[]
  tagOnlyFolders: string[]
}

interface RawItem {
  name?: string
  item?: RawItem[]
  request?: any
}

export function parsePostmanCollection(raw: string): PostmanImportResult {
  const warnings: string[] = []
  let doc: any
  try {
    doc = JSON.parse(raw)
  } catch (e: any) {
    throw new Error(`Invalid JSON: ${e?.message ?? 'could not parse'}`)
  }
  if (!doc || !Array.isArray(doc.item)) {
    throw new Error('Not a Postman Collection (missing top-level "item").')
  }

  const requests: DraftRequest[] = []
  const operations: PostmanImportResult['operations'] = []

  function walk(items: RawItem[], folderPath: string[]) {
    for (const item of items ?? []) {
      if (Array.isArray(item.item)) {
        // Folder entry — extends the path; its requests live inside.
        walk(item.item, [...folderPath, item.name ?? ''])
        continue
      }
      if (!item.request) continue // stray empty folder entry
      const tag = folderPath.join('/')
      const request = toDraft(item.name ?? '', item.request, warnings)
      requests.push(request)
      operations.push({ request, tag })
    }
  }
  walk(doc.item ?? [], [])

  return {
    requests,
    operations,
    warnings,
    tagOnlyFolders: []
  }
}

function toDraft(name: string, req: any, warnings: string[]): DraftRequest {
  return {
    id: null,
    folderId: null,
    name,
    method: String(req?.method ?? 'GET').toUpperCase() as DraftRequest['method'],
    url: flattenUrl(req?.url),
    headers: keyValueRows(req?.header),
    params: queryRows(req?.url),
    body: toBody(req?.body, warnings),
    auth: toAuth(req?.auth, warnings),
    scripts: { preRequest: '', postResponse: '' },
    settings: defaultRequestSettings()
  }
}

// Postman url: string shorthand or { raw, query, protocol, host, path }.
// Prefer `raw` (verbatim, keeps {{variables}}); assemble from pieces only
// when raw is missing.
function flattenUrl(url: any): string {
  if (typeof url === 'string') return url
  if (!url) return ''
  if (typeof url.raw === 'string' && url.raw) return url.raw
  const host = Array.isArray(url.host) ? url.host.join('.') : url.host ?? ''
  const path = Array.isArray(url.path) ? url.path.join('/') : url.path ?? ''
  const query = Array.isArray(url.query)
    ? url.query.filter((q: any) => q?.key).map((q: any) => `${q.key}=${q.value ?? ''}`).join('&')
    : ''
  const base = host ? `${url.protocol ?? 'https'}://${host}${path ? '/' + path : ''}` : path
  return query ? `${base}?${query}` : base
}

function keyValueRows(rows: any): KeyValueRow[] {
  return (Array.isArray(rows) ? rows : [])
    .filter((r: any) => r && String(r.key ?? '').trim())
    .map((r: any) => ({ key: String(r.key), value: String(r.value ?? ''), enabled: r.disabled !== true }))
}

function queryRows(url: any): KeyValueRow[] {
  return (Array.isArray(url?.query) ? url.query : [])
    .filter((q: any) => q && String(q.key ?? '').trim())
    .map((q: any) => ({ key: String(q.key), value: String(q.value ?? ''), enabled: q.disabled !== true }))
}

function toBody(body: any, warnings: string[]): RequestBody {
  if (!body || body.mode === undefined) return { mode: 'none' }

  if (body.mode === 'raw') {
    const lang = body.options?.raw?.language
    const rawType = lang === 'json' ? 'json' : lang === 'xml' ? 'xml' : 'text'
    return { mode: 'raw', rawType, rawText: String(body.raw ?? '') }
  }

  if (body.mode === 'urlencoded') {
    const rows = (Array.isArray(body.urlencoded) ? body.urlencoded : [])
      .filter((r: any) => r && String(r.key ?? '').trim())
      .map((r: any) => ({ key: String(r.key), value: String(r.value ?? ''), enabled: r.disabled !== true }))
    return rows.length > 0
      ? { mode: 'urlencoded', urlencoded: rows }
      : { mode: 'none' }
  }

  if (body.mode === 'formdata') {
    const rows = (Array.isArray(body.formdata) ? body.formdata : [])
      .filter((r: any) => r && String(r.key ?? '').trim())
      .map((r: any) =>
        r.type === 'file'
          ? { key: String(r.key), kind: 'file', enabled: r.disabled !== true, file: null, fileName: String(r.src ?? '').split(/[\\/]/).pop() || 'file' }
          : { key: String(r.key), kind: 'text', enabled: r.disabled !== true, value: String(r.value ?? '') }
      )
    return rows.length > 0
      ? { mode: 'formdata', formdata: rows }
      : { mode: 'none' }
  }

  if (body.mode === 'graphql') {
    return {
      mode: 'graphql',
      graphqlQuery: typeof body.query === 'string' ? body.query : '',
      graphqlVariables:
        body.variables && typeof body.variables === 'object'
          ? JSON.stringify(body.variables, null, 2)
          : ''
    }
  }

  if (body.mode === 'file') {
    // Postman binary mode carries only a file path (no bytes) — import the
    // reference; the user re-picks the local file before sending.
    const src = String(body.file?.src ?? '')
    return src
      ? { mode: 'binary', binaryFile: { file: null, fileName: src.split(/[\\/]/).pop() || 'file' } }
      : { mode: 'none' }
  }

  warnings.push(`Unsupported Postman body mode "${body.mode}" was skipped.`)
  return { mode: 'none' }
}

// Recognizable Postman auth blocks map back to our per-request auth. The
// v2.1 style uses arrays of {key, value} pairs; some tools emit plain
// objects — accept both.
function toAuth(auth: any, warnings: string[]): DraftRequest['auth'] {
  if (!auth?.type) return { type: 'none' }
  const pairList = auth[auth.type]
  const pairs = Array.isArray(pairList)
    ? Object.fromEntries(pairList.map((p: any) => [String(p.key), String(p.value ?? '')]))
    : ((pairList ?? {}) as Record<string, string>)
  if (auth.type === 'bearer') {
    return { type: 'bearer', token: pairs.token ?? '' }
  }
  if (auth.type === 'basic') {
    return { type: 'basic', username: pairs.username ?? '', password: pairs.password ?? '' }
  }
  if (auth.type === 'apikey') {
    return {
      type: 'apikey',
      key: pairs.key ?? '',
      value: pairs.value ?? '',
      addTo: pairs.in === 'query' ? 'query' : 'header'
    }
  }
  if (auth.type === 'oauth2') {
    const grantType = pairs.grantType ?? 'client_credentials'
    if (grantType !== 'client_credentials') {
      warnings.push(`OAuth2 grant type "${grantType}" is not supported — request imports without auth.`)
      return { type: 'none' }
    }
    return {
      type: 'oauth2',
      tokenUrl: pairs.accessTokenUrl ?? pairs.tokenUrl ?? '',
      clientId: pairs.clientId ?? '',
      clientSecret: pairs.clientSecret ?? '',
      scope: pairs.scope ?? ''
    }
  }
  return { type: 'none' }
}
