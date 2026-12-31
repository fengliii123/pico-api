// Insomnia v4 export ("Insomnia format") importer. Reuses the OpenAPI
// import pipeline shape (operations + folder tags) so the modal's preview,
// dedup, and nested-folder creation all apply unchanged.
//
// Format sketch:
// { resources: [
//   { _type: 'workspace', _id: 'wrk_1' },
//   { _type: 'folder',    _id: 'fld_1', parentId: 'wrk_1', name: 'API' },
//   { _type: 'request',   _id: 'req_1', parentId: 'fld_1', name: 'Login',
//     method: 'POST', url: 'https://…',
//     headers: [{ name, value, disabled }],
//     authentication: { type, … },
//     body: { mimeType, text, params: [{ name, value, disabled }] } } ] }

import type { DraftRequest, AuthConfig, KeyValueRow, RequestBody } from './types'
import { defaultRequestSettings } from './defaults'

export interface InsomniaImportResult {
  requests: DraftRequest[]
  operations: Array<{ request: DraftRequest; tag: string }>
  warnings: string[]
  tagOnlyFolders: string[]
}

export function looksLikeInsomniaExport(probe: any): boolean {
  return Array.isArray(probe?.resources) &&
    probe.resources.some((r: any) => r?._type === 'request' || r?._type === 'folder' || r?._type === 'workspace')
}

export function parseInsomniaExport(raw: string): InsomniaImportResult {
  const warnings: string[] = []
  const doc = JSON.parse(raw)
  if (!looksLikeInsomniaExport(doc)) {
    throw new Error('Not an Insomnia export (missing resources).')
  }

  // Parent paths: workspace is the root; folders nest via parentId chains.
  const pathById = new Map<string, string>()
  for (const r of doc.resources as any[]) {
    if (r?._type === 'workspace') pathById.set(String(r._id ?? ''), '')
    else if (r?._type === 'folder' && r._id) {
      const parent = pathById.get(String(r.parentId ?? '')) ?? ''
      pathById.set(String(r._id), parent ? `${parent}/${r.name ?? ''}` : String(r.name ?? ''))
    }
  }

  const requests: DraftRequest[] = []
  const operations: InsomniaImportResult['operations'] = []
  let unnamed = 0

  for (const r of doc.resources as any[]) {
    if (r?._type !== 'request') continue
    const parent = pathById.get(String(r.parentId ?? ''))
    // Requests pointing at an unknown parent (detached folder) still import
    // — they land at the top level instead of being dropped.
    const tag = typeof parent === 'string' ? parent : ''
    let name = String(r.name ?? '')
    if (!name) name = `Insomnia request ${++unnamed}`
    const request = toDraft(name, r, warnings)
    requests.push(request)
    operations.push({ request, tag })
  }

  if (operations.length === 0) {
    warnings.push('No requests found in the Insomnia export.')
  }

  return { requests, operations, warnings, tagOnlyFolders: [] }
}

function toDraft(name: string, r: any, warnings: string[]): DraftRequest {
  return {
    id: null,
    folderId: null,
    name,
    method: String(r?.method ?? 'GET').toUpperCase() as DraftRequest['method'],
    url: String(r?.url ?? ''),
    headers: kvRows(r?.headers),
    params: kvRows(r?.parameters),
    body: toBody(r?.body, warnings),
    auth: toAuth(r?.authentication, warnings),
    scripts: { preRequest: '', postResponse: '' },
    settings: defaultRequestSettings()
  }
}

function kvRows(rows: any): KeyValueRow[] {
  return (Array.isArray(rows) ? rows : [])
    .filter((h: any) => h && String(h.name ?? h.key ?? '').trim())
    .map((h: any) => ({
      key: String(h.name ?? h.key),
      value: String(h.value ?? ''),
      enabled: h.disabled !== true
    }))
}

function toBody(body: any, warnings: string[]): RequestBody {
  if (!body || !body.mimeType) return { mode: 'none' }
  const mime = String(body.mimeType)

  if (mime.includes('json')) {
    return { mode: 'raw', rawType: 'json', rawText: String(body.text ?? '') }
  }
  if (mime.includes('xml')) {
    return { mode: 'raw', rawType: 'xml', rawText: String(body.text ?? '') }
  }
  if (mime.includes('x-www-form-urlencoded')) {
    const rows = kvRows(body.params)
    return rows.length > 0 ? { mode: 'urlencoded', urlencoded: rows } : { mode: 'none' }
  }
  if (mime.includes('multipart/form-data')) {
    const rows = kvRows(body.params).map(row => ({
      ...row,
      kind: 'text' as const,
      value: row.value
    }))
    return rows.length > 0 ? { mode: 'formdata', formdata: rows } : { mode: 'none' }
  }
  if (mime === 'binaryData' || mime.includes('octet-stream')) {
    warnings.push('Insomnia binary/file bodies import as no body — pick the file manually.')
    return { mode: 'none' }
  }
  // GraphQL bodies arrive as plain JSON text (Insomnia stores the query in
  // body.text) — keep them as raw JSON, which is what goes on the wire.
  return { mode: 'raw', rawType: 'text', rawText: String(body.text ?? '') }
}

function toAuth(auth: any, warnings: string[]): AuthConfig {
  if (!auth?.type) return { type: 'none' }
  const s = (v: any) => String(v ?? '')
  switch (auth.type) {
    case 'bearer':
      return { type: 'bearer', token: s(auth.token) }
    case 'basic':
      return { type: 'basic', username: s(auth.username), password: s(auth.password) }
    case 'apikey':
      return {
        type: 'apikey',
        key: s(auth.key),
        value: s(auth.value),
        addTo: auth.location === 'queryparams' ? 'query' : 'header'
      }
    case 'oauth2':
      if (auth.grantType !== 'client_credentials') {
        warnings.push(`Insomnia OAuth2 grant type "${s(auth.grantType)}" is not supported — imported without auth.`)
        return { type: 'none' }
      }
      return {
        type: 'oauth2',
        tokenUrl: s(auth.accessTokenUrl),
        clientId: s(auth.clientId),
        clientSecret: s(auth.clientSecret),
        scope: s(auth.scope)
      }
    default:
      warnings.push(`Insomnia auth type "${s(auth.type)}" is not supported — imported without auth.`)
      return { type: 'none' }
  }
}
