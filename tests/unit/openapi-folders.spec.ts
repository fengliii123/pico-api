import { describe, it, expect } from 'vitest'
import { exportOpenApi } from '../../src/core/openapi/export'
import { tagSegments, parseOpenApi } from '../../src/core/openapi/import'
import type { SavedRequest, Folder } from '../../src/core/types'

function req(id: string, folderId: string | null, name: string, url: string): SavedRequest {
  return {
    id, folderId, name, method: 'GET', url,
    headers: [], params: [], body: { mode: 'none' },
    order: 0, createdAt: 0, updatedAt: 0
  } as SavedRequest
}

const folders: Folder[] = [
  { id: 'f1', parentId: null, name: '促销', order: 0, createdAt: 0, updatedAt: 0 } as Folder,
  { id: 'f2', parentId: 'f1', name: '二维码', order: 1, createdAt: 0, updatedAt: 0 } as Folder,
  { id: 'f3', parentId: null, name: '库存', order: 2, createdAt: 0, updatedAt: 0 } as Folder
]

describe('openapi export: nested folders', () => {
  it('tag is the full folder path with / separators', () => {
    const requests = [
      req('r1', 'f2', '下载二维码', 'http://x/v1/qr/download'),
      req('r2', 'f1', '促销列表', 'http://x/v1/promo/list'),
      req('r3', 'f3', '库存查询', 'http://x/v1/stock')
    ]
    const doc = JSON.parse(exportOpenApi({
      scope: 'collection', requests, folders
    }))
    expect(doc.paths['/v1/qr/download'].get.tags).toEqual(['促销/二维码'])
    expect(doc.paths['/v1/promo/list'].get.tags).toEqual(['促销'])
    expect(doc.paths['/v1/stock'].get.tags).toEqual(['库存'])
    // Top-level tags list every used path so tooling groups them.
    expect(doc.tags.map((t: any) => t.name)).toEqual(['促销/二维码', '促销', '库存'])
  })

  it('folder-scope export includes descendant sub-folder requests', () => {
    const requests = [
      req('r1', 'f2', '下载二维码', 'http://x/v1/qr/download'),
      req('r2', 'f1', '促销列表', 'http://x/v1/promo/list'),
      req('r3', 'f3', '库存查询', 'http://x/v1/stock')
    ]
    const doc = JSON.parse(exportOpenApi({
      scope: 'folder', folderIds: ['f1'], requests, folders
    }))
    // f1 + its descendant f2, but NOT the unrelated f3.
    expect(Object.keys(doc.paths).sort()).toEqual(['/v1/promo/list', '/v1/qr/download'])
  })

  it('root-level requests export without tags', () => {
    const requests = [req('r1', null, '根请求', 'http://x/root')]
    const doc = JSON.parse(exportOpenApi({ scope: 'collection', requests, folders }))
    expect(doc.paths['/root'].get.tags).toBeUndefined()
    expect(doc.tags).toBeUndefined()
  })
})

describe('export → import round-trip preserves nesting', () => {
  it('re-importing an exported nested tree yields path-shaped tags', () => {
    const requests = [
      req('r1', 'f2', '下载二维码', 'http://x/v1/qr/download'),
      req('r2', 'f1', '促销列表', 'http://x/v1/promo/list')
    ]
    const json = exportOpenApi({ scope: 'collection', requests, folders })
    const parsed = parseOpenApi(json)
    const qr = parsed.operations.find(o => o.request.url.includes('/v1/qr/download'))
    const promo = parsed.operations.find(o => o.request.url.includes('/v1/promo/list'))
    expect(qr?.tag).toBe('促销/二维码')
    expect(promo?.tag).toBe('促销')
    // The importer will create 促销 → 二维码 nested under the destination.
    expect(tagSegments(qr?.tag ?? '')).toEqual(['促销', '二维码'])
  })
})

describe('tagSegments (import side)', () => {
  it('splits nested folder paths', () => {
    expect(tagSegments('促销/二维码')).toEqual(['促销', '二维码'])
    expect(tagSegments('a/b/c')).toEqual(['a', 'b', 'c'])
  })
  it('single name stays a single segment', () => {
    expect(tagSegments('库存')).toEqual(['库存'])
  })
  it('drops empty segments from stray slashes', () => {
    expect(tagSegments('/a//b/')).toEqual(['a', 'b'])
    expect(tagSegments('  ')).toEqual([])
  })
})
