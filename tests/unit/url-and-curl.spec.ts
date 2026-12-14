import { describe, expect, it } from 'vitest'
import { joinParamsToUrl, urlWithParams } from '@/core/url'
import { draftToCurl } from '@/core/curl'
import { defaultRequestSettings } from '@/core/defaults'
import type { DraftRequest, EnvironmentVariable } from '@/core/types'

describe('joinParamsToUrl: placeholder handling', () => {
  const rows = [
    { id: '1', key: 't', value: '{{ts}}', enabled: true },
    { id: '2', key: 'q', value: 'hello world', enabled: true }
  ]

  it('keeps {{var}} placeholders readable in the URL bar', () => {
    expect(joinParamsToUrl('https://api.test/x', rows)).toBe(
      'https://api.test/x?t={{ts}}&q=hello%20world'
    )
  })

  it('still encodes non-placeholder values', () => {
    expect(joinParamsToUrl('https://api.test', rows)).toContain('q=hello%20world')
  })

  it('urlWithParams leaves placeholders intact end-to-end', () => {
    expect(urlWithParams('https://api.test/x', rows)).toBe('https://api.test/x?t={{ts}}&q=hello%20world')
  })
})

describe('draftToCurl: environment variable resolution', () => {
  const draft: DraftRequest = {
    id: 'd1',
    folderId: null,
    name: 'req',
    method: 'GET',
    url: '{{baseUrl}}/users',
    headers: [{ id: 'h1', key: '', value: '', enabled: true }],
    params: [{ id: 'p1', key: 'limit', value: '10', enabled: true }],
    body: { mode: 'none' },
    auth: { type: 'none' },
    scripts: { preRequest: '', postResponse: '' },
    settings: defaultRequestSettings()
  }
  const env: EnvironmentVariable[] = [{ key: 'baseUrl', value: 'https://api.example.com', enabled: true }]

  it('exports the resolved URL, not the raw {{var}} placeholder', () => {
    const cmd = draftToCurl(draft, env, [])
    expect(cmd).toContain('https://api.example.com/users')
    expect(cmd).not.toContain('{{baseUrl}}')
  })
})

describe('fromCurl: parsing edge cases', () => {
  it('keeps custom HTTP methods like PROPFIND instead of degrading to GET', async () => {
    const { fromCurl } = await import('@/core/curl')
    const { request } = fromCurl('curl -X PROPFIND https://dav.example.com/inbox/')
    expect(request.method).toBe('PROPFIND')
  })

  it('joins multiple -d values with & instead of dropping earlier ones', async () => {
    const { fromCurl } = await import('@/core/curl')
    const { request } = fromCurl("curl -d 'a=1' -d 'b=2' https://api.test/x")
    expect(request.body.rawText).toBe('a=1&b=2')
    const { request: urlencoded } = fromCurl(
      "curl -H 'Content-Type: application/x-www-form-urlencoded' -d 'a=1' -d 'b=2' https://api.test/x")
    expect(urlencoded.body.urlencoded?.map(r => `${r.key}=${r.value}`).join('&')).toBe('a=1&b=2')
  })

  it('parses -F text and file fields into formdata rows', async () => {
    const { fromCurl } = await import('@/core/curl')
    const { request } = fromCurl(
      "curl -F 'name=alice' -F 'avatar=@C:\\pics\\me.png' -F 'doc=@/tmp/doc.pdf' https://api.test/upload"
    )
    expect(request.body.mode).toBe('formdata')
    const rows = request.body.formdata ?? []
    expect(rows.find(r => r.key === 'name')).toMatchObject({ kind: 'text', value: 'alice' })
    expect(rows.find(r => r.key === 'avatar')).toMatchObject({ kind: 'file', fileName: 'me.png' })
    expect(rows.find(r => r.key === 'doc')).toMatchObject({ kind: 'file', fileName: 'doc.pdf' })
  })

  it('drops the copied multipart Content-Type boundary on -F import', async () => {
    const { fromCurl } = await import('@/core/curl')
    const { request } = fromCurl(
      "curl -H 'Content-Type: multipart/form-data; boundary=----XYZ' -F 'a=1' https://api.test/up"
    )
    expect(request.body.mode).toBe('formdata')
    const ct = request.headers.find(h => h.key.toLowerCase() === 'content-type')
    expect(ct).toBeUndefined()
  })

  it('parses PowerShell backtick continuation and escapes', async () => {
    const { fromCurl } = await import('@/core/curl')
    const cmd = 'curl "https://api.test/x?`$filter=name" `\n  -H "Authorization: Bearer t" `\n  -d "{`"a`":1}"'
    const { request } = fromCurl(cmd)
    expect(request.url).toBe('https://api.test/x')
    expect(request.params.map(p => `${p.key}=${p.value}`).join('&')).toBe('$filter=name')
    expect(request.headers[0]).toMatchObject({ key: 'Authorization', value: 'Bearer t' })
    expect(request.body.rawText).toBe('{\n  "a": 1\n}')
  })
})

describe('toFetch: JS snippet generation', () => {
  const draft: DraftRequest = {
    id: 'd1', folderId: null, name: 'req', method: 'POST',
    url: '{{baseUrl}}/users',
    headers: [{ id: 'h1', key: 'X-Api-Key', value: 'k-1', enabled: true }],
    params: [],
    body: { mode: 'raw', rawType: 'json', rawText: '{"a":1}' },
    auth: { type: 'none' },
    scripts: { preRequest: '', postResponse: '' },
    settings: defaultRequestSettings()
  }
  const env: EnvironmentVariable[] = [{ key: 'baseUrl', value: 'https://api.example.com', enabled: true }]

  it('renders a runnable await fetch with resolved URL, headers and body', async () => {
    const { toFetch } = await import('@/core/curl')
    const { normalize } = await import('@/core/http')
    const code = toFetch(draft, normalize(draft, env, []))
    expect(code).toContain('await fetch("https://api.example.com/users"')
    expect(code).toContain('method: "POST"')
    expect(code).toContain('"X-Api-Key": "k-1"')
    expect(code).toContain('body: "{\\"a\\":1}"')
  })
})
