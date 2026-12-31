// HAR (HTTP Archive) importer — turn captured DevTools/proxy traffic into
// replayable requests. Reuses the OpenAPI import pipeline shape (operations
// + folder tags); each entry groups under its URL host so a capture session
// comes back as a browsable tree instead of one flat pile.
//
// Format sketch:
// { log: { entries: [ { request: { method, url,
//     headers: [{ name, value }], queryString: [{ name, value }],
//     cookies: [...], postData: { mimeType, text, params: [{ name, value }] } } } ] } }

import type { DraftRequest, KeyValueRow, RequestBody } from './types'
import { defaultRequestSettings } from './defaults'

export interface HarImportResult {
  requests: DraftRequest[]
  operations: Array<{ request: DraftRequest; tag: string }>
  warnings: string[]
  tagOnlyFolders: string[]
}

export function looksLikeHar(probe: any): boolean {
  return Array.isArray(probe?.log?.entries)
}

export function parseHarImport(raw: string): HarImportResult {
  const warnings: string[] = []
  const doc = JSON.parse(raw)
  if (!looksLikeHar(doc)) {
    throw new Error('Not a HAR file (missing log.entries).')
  }

  const requests: DraftRequest[] = []
  const operations: HarImportResult['operations'] = []
  const usedNames = new Set<string>()
  let cookieWarned = false

  const entries = doc.log.entries as any[]
  for (const entry of entries ?? []) {
    const req = entry?.request
    if (!req?.url) continue

    let url = String(req.url)
    const qs = (Array.isArray(req.queryString) ? req.queryString : [])
      .filter((q: any) => q && String(q.name ?? '').trim())
    // Most producers already fold the query string into `url`; only rebuild
    // it when the entry carries queryString but the URL has no `?`.
    if (qs.length > 0 && !url.includes('?')) {
      url += '?' + qs.map((q: any) => `${encodeURIComponent(String(q.name))}=${encodeURIComponent(String(q.value ?? ''))}`).join('&')
    }

    if (!cookieWarned && Array.isArray(req.cookies) && req.cookies.length > 0) {
      cookieWarned = true
      warnings.push('HAR cookie entries are skipped — cookies live in headers or the browser jar.')
    }

    const host = hostOf(url)
    const request = toDraft(uniqueName(req, usedNames), req, url, warnings)
    requests.push(request)
    operations.push({ request, tag: host })
  }

  if (operations.length === 0) {
    warnings.push('No entries found in the HAR file.')
  }

  return { requests, operations, warnings, tagOnlyFolders: [] }
}

function hostOf(url: string): string {
  try {
    return new URL(url).host || 'unknown'
  } catch {
    return 'unknown'
  }
}

function uniqueName(req: any, used: Set<string>): string {
  let pathname = ''
  try {
    pathname = new URL(String(req.url)).pathname
  } catch { /* keep empty */ }
  const base = `${String(req.method ?? 'GET').toUpperCase()} ${pathname || String(req.url ?? '')}`
  let name = base
  let n = 2
  while (used.has(name)) name = `${base} (${n++})`
  used.add(name)
  return name
}

function toDraft(name: string, req: any, url: string, warnings: string[]): DraftRequest {
  return {
    id: null,
    folderId: null,
    name,
    method: String(req?.method ?? 'GET').toUpperCase() as DraftRequest['method'],
    url,
    headers: kvRows(req?.headers),
    params: kvRows(req?.queryString),
    body: toBody(req?.postData, warnings),
    auth: { type: 'none' },
    scripts: { preRequest: '', postResponse: '' },
    settings: defaultRequestSettings()
  }
}

function kvRows(rows: any): KeyValueRow[] {
  return (Array.isArray(rows) ? rows : [])
    .filter((h: any) => h && String(h.name ?? '').trim())
    .map((h: any) => ({ key: String(h.name), value: String(h.value ?? ''), enabled: true }))
}

function toBody(postData: any, warnings: string[]): RequestBody {
  if (!postData) return { mode: 'none' }
  const mime = String(postData.mimeType ?? '')
  const text = typeof postData.text === 'string' ? postData.text : ''

  if (mime.includes('x-www-form-urlencoded')) {
    const rows = kvRows(postData.params)
    return rows.length > 0 ? { mode: 'urlencoded', urlencoded: rows } : text ? { mode: 'raw', rawType: 'text', rawText: text } : { mode: 'none' }
  }
  if (mime.includes('multipart/form-data')) {
    const rows = kvRows(postData.params).map(row => ({ ...row, kind: 'text' as const }))
    if (rows.some(r => r.value === '')) {
      warnings.push('multipart values are not preserved by HAR — text fields only.')
    }
    return rows.length > 0 ? { mode: 'formdata', formdata: rows } : { mode: 'none' }
  }
  if (mime.includes('json')) {
    return { mode: 'raw', rawType: 'json', rawText: text }
  }
  if (mime.includes('xml')) {
    return { mode: 'raw', rawType: 'xml', rawText: text }
  }
  if (text) {
    return { mode: 'raw', rawType: 'text', rawText: text }
  }
  if (mime.includes('octet-stream') || mime === 'binaryData') {
    warnings.push('HAR binary bodies import as no body.')
  }
  return { mode: 'none' }
}
