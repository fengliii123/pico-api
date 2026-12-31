// Collection → Postman Collection v2.1 exporter.
//
// Why this format exists alongside the OpenAPI one: OpenAPI allows exactly
// one operation per (method, path), so a tree that keeps the same endpoint
// in multiple environment folders ("信科环境/..." vs "恒邦环境/...") loses
// copies on export. Postman's v2.1 schema has no such limit and models the
// folder tree natively — export → import round-trips the tree 1:1,
// duplicates and order included.
//
// Folder hierarchy → nested `item` arrays; sibling order follows the
// saved `order` field. Request auth maps to Postman's auth block; body
// modes map to raw / urlencoded / formdata.

import type { SavedRequest, Folder, KeyValueRow, RequestBody, FormDataRow } from '@/core/types'

export interface PostmanExportOptions {
  scope: 'single' | 'folder' | 'collection'
  title?: string
  description?: string
  requestIds?: string[]
  folderIds?: string[]
  requests: SavedRequest[]
  folders: Folder[]
}

interface PostmanUrl {
  raw: string
  query?: Array<{ key: string; value?: string; disabled?: boolean }>
}

interface PostmanRequest {
  method: string
  header?: Array<{ key: string; value: string; disabled?: boolean }>
  url?: PostmanUrl | string
  body?: any
  description?: string
}

interface PostmanItem {
  name: string
  item?: PostmanItem[]
  request?: PostmanRequest
  response?: unknown[]
}

// Build the v2.1 document as pretty JSON. `warnings` collects notes (kept
// for parity with the OpenAPI exporter's call signature — the Postman
// format has no drops, so currently always empty).
export function exportPostmanCollection(opts: PostmanExportOptions, warnings?: string[]): string {
  void warnings
  const folderById = new Map(opts.folders.map(f => [f.id, f]))
  const childrenFolders = new Map<string | null, Folder[]>()
  const childrenRequests = new Map<string | null, SavedRequest[]>()

  for (const f of opts.folders) {
    const list = childrenFolders.get(f.parentId) ?? []
    list.push(f)
    childrenFolders.set(f.parentId, list)
  }
  for (const r of opts.requests) {
    const key = r.folderId ?? ''
    const list = childrenRequests.get(key) ?? []
    list.push(r)
    childrenRequests.set(key, list)
  }
  // Stable user-facing order everywhere.
  for (const [k, list] of childrenFolders) childrenFolders.set(k, list.sort((a, b) => a.order - b.order))
  for (const [k, list] of childrenRequests) childrenRequests.set(k, list.sort((a, b) => a.order - b.order))

  // The subset of folders in scope (collection: all; folder: selected +
  // descendants; single: none).
  const inScopeFolders = new Set<string>()
  if (opts.scope === 'collection') {
    for (const f of opts.folders) inScopeFolders.add(f.id)
  } else if (opts.scope === 'folder') {
    const selected = new Set(opts.folderIds ?? [])
    let grew = true
    while (grew) {
      grew = false
      for (const f of opts.folders) {
        if (inScopeFolders.has(f.id)) continue
        if (f.parentId !== null && (selected.has(f.parentId) || inScopeFolders.has(f.parentId))) {
          inScopeFolders.add(f.id)
          grew = true
        }
      }
    }
  }

  function buildFolderItems(parentId: string | null): PostmanItem[] {
    const items: PostmanItem[] = []
    // Collection walks the whole tree; folder scope only descends into the
    // selected folders (and their descendants); single has no folder shell.
    const folders = (childrenFolders.get(parentId) ?? []).filter(f =>
      opts.scope === 'collection' || inScopeFolders.has(f.id)
    )
    for (const f of folders) {
      // The recursive call already carries the sub-folder's own requests.
      items.push({ name: f.name, item: buildFolderItems(f.id) })
    }
    for (const r of childrenRequests.get(parentId ?? '') ?? []) {
      if (opts.scope === 'single' && !(opts.requestIds ?? []).includes(r.id)) continue
      items.push(requestItem(r))
    }
    return items
  }

  // 'single' has no folder context — emit just the selected request(s).
  let items: PostmanItem[]
  if (opts.scope === 'single') {
    const ids = new Set(opts.requestIds ?? [])
    items = opts.requests.filter(r => ids.has(r.id)).map(requestItem)
  } else {
    items = buildFolderItems(null)
  }

  const doc: any = {
    info: {
      name: opts.title?.trim() || defaultTitle(opts),
      description: opts.description?.trim() || undefined,
      schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json'
    },
    item: items
  }
  if (!doc.info.description) delete doc.info.description

  return JSON.stringify(doc, null, 2)
}

function defaultTitle(opts: PostmanExportOptions): string {
  if (opts.scope === 'single' && (opts.requestIds?.length ?? 0) > 0) {
    const id = opts.requestIds![0]
    const r = opts.requests.find(x => x.id === id)
    if (r?.name) return r.name
  }
  if (opts.scope === 'folder' && opts.folderIds?.length) {
    const f = opts.folders.find(x => x.id === opts.folderIds![0])
    if (f?.name) return f.name
  }
  return 'Pico API Export'
}

function requestItem(r: SavedRequest): PostmanItem {
  const request: PostmanRequest = {
    method: r.method.toUpperCase(),
    url: buildUrl(r)
  }
  const headers = (r.headers ?? []).filter(h => h.key.trim()).map(h => ({
    key: h.key,
    value: h.value ?? '',
    ...(h.enabled ? {} : { disabled: true })
  }))
  if (headers.length > 0) request.header = headers

  const auth = buildAuth(r)
  if (auth) (request as any).auth = auth

  const body = buildBody(r.body)
  if (body) request.body = body

  return {
    name: r.name || 'Untitled Request',
    request,
    response: []
  }
}

// Postman accepts a plain string URL, but emitting { raw, query } keeps the
// saved query rows visible/editable in Postman's UI.
function buildUrl(r: SavedRequest): PostmanUrl {
  const raw = r.url ?? ''
  const qIdx = raw.indexOf('?')
  if (qIdx < 0) return { raw }
  const query = r.params?.filter(p => p.key.trim()).map(p => ({
    key: p.key,
    value: p.value ?? '',
    ...(p.enabled ? {} : { disabled: true })
  }))
  return { raw, ...(query && query.length > 0 ? { query } : {}) }
}

function buildAuth(r: SavedRequest): any | undefined {
  const auth = r.auth
  if (!auth || auth.type === 'none') return undefined
  if (auth.type === 'bearer') {
    return { type: 'bearer', bearer: [{ key: 'token', value: auth.token ?? '', type: 'string' }] }
  }
  if (auth.type === 'basic') {
    return {
      type: 'basic',
      basic: [
        { key: 'username', value: auth.username ?? '', type: 'string' },
        { key: 'password', value: auth.password ?? '', type: 'string' }
      ]
    }
  }
  if (auth.type === 'apikey') {
    return {
      type: 'apikey',
      apikey: [
        { key: 'key', value: auth.key ?? '', type: 'string' },
        { key: 'value', value: auth.value ?? '', type: 'string' },
        { key: 'in', value: auth.addTo === 'query' ? 'query' : 'header', type: 'string' }
      ]
    }
  }
  if (auth.type === 'oauth2') {
    // Postman's canonical key for the client-credentials token endpoint is
    // accessTokenUrl; the runtime `token` is intentionally NOT exported.
    const rows: Array<{ key: string; value: string; type: string }> = [
      { key: 'grantType', value: 'client_credentials', type: 'string' },
      { key: 'accessTokenUrl', value: auth.tokenUrl ?? '', type: 'string' },
      { key: 'clientId', value: auth.clientId ?? '', type: 'string' },
      { key: 'clientSecret', value: auth.clientSecret ?? '', type: 'string' }
    ]
    if (auth.scope) rows.push({ key: 'scope', value: auth.scope, type: 'string' })
    return { type: 'oauth2', oauth2: rows }
  }
  return undefined
}

function buildBody(body: RequestBody): any | undefined {
  if (!body || body.mode === 'none') return undefined

  if (body.mode === 'raw') {
    const t = body.rawType ?? 'json'
    return {
      mode: 'raw',
      raw: body.rawText ?? '',
      options: { raw: { language: t === 'json' ? 'json' : t === 'xml' ? 'xml' : 'text' } }
    }
  }

  if (body.mode === 'graphql') {
    // Postman stores variables as a plain object. The editor keeps JSON
    // text; an unparseable draft exports as an empty object.
    let variables: unknown = {}
    const rawVars = (body.graphqlVariables ?? '').trim()
    if (rawVars) {
      try {
        variables = JSON.parse(rawVars)
      } catch {
        variables = {}
      }
    }
    return { mode: 'graphql', query: body.graphqlQuery ?? '', variables }
  }

  if (body.mode === 'binary') {
    // Postman binary mode carries a file path only — export the name; the
    // actual File object stays local by design.
    const fileName = body.binaryFile?.fileName
    return fileName
      ? { mode: 'file', file: { src: fileName } }
      : undefined
  }

  if (body.mode === 'urlencoded' && body.urlencoded) {
    return {
      mode: 'urlencoded',
      urlencoded: kvRows(body.urlencoded)
    }
  }

  if (body.mode === 'formdata' && body.formdata) {
    return {
      mode: 'formdata',
      formdata: body.formdata.filter(row => row.key.trim()).map(row =>
        row.kind === 'file'
          ? { key: row.key, type: 'file', src: row.fileName ?? '', ...(row.enabled ? {} : { disabled: true }) }
          : { key: row.key, value: row.value ?? '', type: 'text', ...(row.enabled ? {} : { disabled: true }) }
      )
    }
  }

  return undefined
}

function kvRows(rows: KeyValueRow[]): Array<{ key: string; value?: string; disabled?: boolean }> {
  return rows.filter(r => r.key.trim()).map(r => ({
    key: r.key,
    value: r.value ?? '',
    ...(r.enabled ? {} : { disabled: true })
  }))
}

