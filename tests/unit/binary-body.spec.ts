import { describe, it, expect } from 'vitest'
import { serializeBody } from '../../src/core/body'
import { processHeaders } from '../../src/core/headers'
import { exportPostmanCollection } from '../../src/core/postman/export'
import { parsePostmanCollection } from '../../src/core/postman/import'
import type { RequestBody, SavedRequest } from '../../src/core/types'

function makeFile(name = 'photo.jpg'): File {
  return new File([new Uint8Array([1, 2, 3])], name, { type: 'image/jpeg' })
}

describe('binary body', () => {
  it('serializes to the picked File (raw bytes, byte-exact)', () => {
    const f = makeFile()
    const body: RequestBody = { mode: 'binary', binaryFile: { file: f, fileName: f.name, fileType: 'image/jpeg' } }
    expect(serializeBody(body)).toBe(f)
  })

  it('no file picked → no body sent', () => {
    expect(serializeBody({ mode: 'binary', binaryFile: { file: null, fileName: 'x' } })).toBeUndefined()
    expect(serializeBody({ mode: 'binary' })).toBeUndefined()
  })

  it('auto Content-Type prefers the file MIME type', () => {
    const body: RequestBody = { mode: 'binary', binaryFile: { file: makeFile(), fileType: 'image/jpeg' } }
    const { headers } = processHeaders([], body)
    expect(headers['Content-Type']).toBe('image/jpeg')
  })

  it('auto Content-Type falls back to application/octet-stream', () => {
    const body: RequestBody = { mode: 'binary', binaryFile: { file: makeFile() } }
    const { headers } = processHeaders([], body)
    expect(headers['Content-Type']).toBe('application/octet-stream')
  })

  it('user-set Content-Type wins', () => {
    const body: RequestBody = { mode: 'binary', binaryFile: { file: makeFile(), fileType: 'image/jpeg' } }
    const { headers } = processHeaders(
      [{ id: 'h1', key: 'Content-Type', value: 'application/custom', enabled: true }],
      body
    )
    expect(headers['Content-Type']).toBe('application/custom')
  })

  it('postman round-trip: file mode imports as binary and exports back', () => {
    const raw = JSON.stringify({
      info: { name: 'bin', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
      item: [{
        name: 'Upload raw',
        request: {
          method: 'POST',
          url: { raw: 'http://x/upload' },
          body: { mode: 'file', file: { src: '/Users/me/photo.jpg' } }
        }
      }]
    })
    const res = parsePostmanCollection(raw)
    const body = res.requests[0].body
    expect(body.mode).toBe('binary')
    expect(body.binaryFile?.fileName).toBe('photo.jpg')
    expect(body.binaryFile?.file).toBeNull()

    const request = {
      id: 'r1', folderId: null, order: 0, name: 'Upload raw', method: 'POST', url: 'http://x/upload',
      headers: [], params: [], body: { mode: 'binary', binaryFile: { file: null, fileName: 'photo.jpg', fileType: 'image/jpeg' } },
      auth: { type: 'none' },
      scripts: { preRequest: '', postResponse: '' },
      settings: { timeout: 0, followRedirects: true, maxResponseSize: 0 },
      createdAt: 0, updatedAt: 0
    } as SavedRequest
    const item = JSON.parse(exportPostmanCollection({ scope: 'collection', requests: [request], folders: [] })).item[0]
    expect(item.request.body.mode).toBe('file')
    expect(item.request.body.file.src).toBe('photo.jpg')
  })
})
