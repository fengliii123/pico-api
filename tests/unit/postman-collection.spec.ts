import { describe, it, expect } from 'vitest'
import { exportPostmanCollection } from '../../src/core/postman/export'
import { parsePostmanCollection } from '../../src/core/postman/import'
import type { SavedRequest, Folder } from '../../src/core/types'

function req(id: string, folderId: string | null, order: number, name: string, url: string, method = 'GET'): SavedRequest {
  return {
    id, folderId, order, name, method, url,
    headers: [{ id: 'h' + id, key: 'X-Test', value: '1', enabled: true }],
    params: [], body: { mode: 'none' },
    auth: { type: 'none' },
    scripts: { preRequest: '', postResponse: '' },
    settings: { timeout: 0, followRedirects: true, maxResponseSize: 0 },
    createdAt: 0, updatedAt: 0
  } as SavedRequest
}

const folders: Folder[] = [
  { id: 'f1', parentId: null, name: '信科环境', order: 0, createdAt: 0, updatedAt: 0 } as Folder,
  { id: 'f2', parentId: 'f1', name: '理赔', order: 0, createdAt: 0, updatedAt: 0 } as Folder,
  { id: 'f3', parentId: 'f2', name: '三方接口', order: 0, createdAt: 0, updatedAt: 0 } as Folder,
  { id: 'g1', parentId: null, name: '恒邦环境', order: 1, createdAt: 0, updatedAt: 0 } as Folder,
  { id: 'g2', parentId: 'g1', name: '理赔', order: 0, createdAt: 0, updatedAt: 0 } as Folder,
  { id: 'g3', parentId: 'g2', name: '三方接口', order: 0, createdAt: 0, updatedAt: 0 } as Folder
]

// Same endpoint saved in BOTH environment trees — the exact OpenAPI-collision
// case. Postman must keep both.
const requests: SavedRequest[] = [
  req('r1', 'f3', 0, '校验申请号-信科', 'http://x/api/v1/channel/claim/checkApplyNo', 'POST'),
  req('r2', 'g3', 0, '校验申请号-恒邦', 'http://x/api/v1/channel/claim/checkApplyNo', 'POST'),
  req('r3', 'f3', 1, '第二封信科', 'http://x/api/second', 'POST'),
  req('r4', null, 2, '根请求', '{{baseUrl}}/root')
]

describe('exportPostmanCollection', () => {
  it('keeps same-path duplicates and nests folders 1:1', () => {
    const doc = JSON.parse(exportPostmanCollection({ scope: 'collection', requests, folders }))
    // 信科环境 → 理赔 → 三方接口 keeps its copy; 恒邦环境 → 理赔 → 三方接口 keeps the other.
    const xk = doc.item.find((i: any) => i.name === '信科环境')
    const hb = doc.item.find((i: any) => i.name === '恒邦环境')
    const xkLeaf = xk.item.find((i: any) => i.name === '理赔').item.find((i: any) => i.name === '三方接口')
    const hbLeaf = hb.item.find((i: any) => i.name === '理赔').item.find((i: any) => i.name === '三方接口')
    const xkNames = xkLeaf.item.map((i: any) => i.name)
    const hbNames = hbLeaf.item.map((i: any) => i.name)
    expect(xkNames).toContain('校验申请号-信科')
    expect(hbNames).toContain('校验申请号-恒邦')
    expect(xkLeaf.item).toHaveLength(2)
  })

  it('preserves sibling order', () => {
    const doc = JSON.parse(exportPostmanCollection({ scope: 'collection', requests, folders }))
    const xk = doc.item.find((i: any) => i.name === '信科环境')
    const leaf = xk.item.find((i: any) => i.name === '理赔').item.find((i: any) => i.name === '三方接口')
    expect(leaf.item[0].name).toBe('校验申请号-信科')
    expect(leaf.item[1].name).toBe('第二封信科')
  })

  it('root-level requests land in top-level items', () => {
    const doc = JSON.parse(exportPostmanCollection({ scope: 'collection', requests, folders }))
    const root = doc.item.find((i: any) => i.name === '根请求')
    expect(root.request.url.raw).toBe('{{baseUrl}}/root')
  })

  it('maps auth and body modes', () => {
    const withAuth: SavedRequest = {
      ...req('r9', 'f3', 0, '登录', 'http://x/login', 'POST'),
      auth: { type: 'bearer', token: 'tok123' },
      body: { mode: 'raw', rawType: 'json', rawText: '{"a":1}' }
    } as SavedRequest
    const doc = JSON.parse(exportPostmanCollection({ scope: 'single', requestIds: ['r9'], requests: [withAuth], folders }))
    const item = doc.item[0]
    expect(item.request.auth.type).toBe('bearer')
    expect(item.request.auth.bearer[0].value).toBe('tok123')
    expect(item.request.body.mode).toBe('raw')
    expect(item.request.body.options.raw.language).toBe('json')
  })
})

describe('parsePostmanCollection', () => {
  it('round-trips the exported document with tree + duplicates + order', () => {
    const json = exportPostmanCollection({ scope: 'collection', requests, folders })
    const parsed = parsePostmanCollection(json)
    const tags = parsed.operations.map(o => o.tag)
    expect(tags.filter(t => t === '信科环境/理赔/三方接口')).toHaveLength(2)
    expect(tags.filter(t => t === '恒邦环境/理赔/三方接口')).toHaveLength(1)
    const seq = parsed.operations
      .filter(o => o.tag === '信科环境/理赔/三方接口')
      .map(o => o.request.name)
    expect(seq).toEqual(['校验申请号-信科', '第二封信科'])
  })

  it('maps bearer auth and raw json body back', () => {
    const withAuth: SavedRequest = {
      ...req('r9', 'f3', 0, '登录', 'http://x/login', 'POST'),
      auth: { type: 'bearer', token: 'tok123' },
      body: { mode: 'raw', rawType: 'json', rawText: '{"a":1}' }
    } as SavedRequest
    const json = exportPostmanCollection({ scope: 'collection', requests: [withAuth], folders })
    const parsed = parsePostmanCollection(json)
    const r = parsed.requests[0]
    expect(r.auth).toEqual({ type: 'bearer', token: 'tok123' })
    expect(r.body).toEqual({ mode: 'raw', rawType: 'json', rawText: '{"a":1}' })
  })

  it('accepts string-url and structured-url request forms', () => {
    const doc = {
      info: { name: 'mixed', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
      item: [
        { name: 'string url', request: { method: 'GET', url: 'http://x/a?k=1' } },
        { name: 'object url', request: { method: 'GET', url: { raw: 'http://x/b', query: [{ key: 'k', value: '2' }] } } }
      ]
    }
    const parsed = parsePostmanCollection(JSON.stringify(doc))
    expect(parsed.requests[0].url).toBe('http://x/a?k=1')
    // String-form urls keep the query inline — no structured params.
    expect(parsed.requests[0].params).toEqual([])
    expect(parsed.requests[1].url).toBe('http://x/b')
    expect(parsed.requests[1].params).toEqual([{ key: 'k', value: '2', enabled: true }])
  })

  it('throws a clear error for non-Postman JSON', () => {
    expect(() => parsePostmanCollection('{"openapi":"3.0.3","paths":{}}'))
      .toThrow(/Not a Postman Collection/)
  })
})
