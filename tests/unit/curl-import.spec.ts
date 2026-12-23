import { describe, expect, it } from 'vitest'
import { draftToCurl, fromCurl, inferBody } from '@/core/curl'
import { classifyFetchError } from '@/core/http'
import { defaultRequestSettings } from '@/core/defaults'
import type { DraftRequest } from '@/core/types'

describe('fromCurl: curl no-value header syntax (-H \'Name;\')', () => {
  // Chrome DevTools "Copy as cURL" emits `-H 'Name;'` for empty-value
  // headers. Per curl's man page the ';' means "send with empty value"
  // and is NOT part of the header name; `-H 'Name:'` would mean "remove".
  const cmd = [
    "curl 'http://api.example.com/x' \\",
    "  -H 'X-Content-Si;' \\",
    "  -H 'X-System-Id: 1'"
  ].join('\n')

  it('parses -H \'Name;\' as an empty-value header, not a name with ;', () => {
    const { request } = fromCurl(cmd)
    const row = request.headers.find(h => h.key === 'X-Content-Si')
    expect(row).toMatchObject({ key: 'X-Content-Si', value: '', enabled: true })
    expect(request.headers.some(h => h.key.includes(';'))).toBe(false)
  })

  it('normalizes the mangled no-value form -H \'Name;: \' the same way', () => {
    const { request } = fromCurl(cmd.replace("'X-Content-Si;'", "'X-Content-Si;: '"))
    expect(request.headers.find(h => h.key === 'X-Content-Si')?.value).toBe('')
    expect(request.headers.some(h => h.key.includes(';'))).toBe(false)
  })

  it('keeps normal Name: value headers untouched', () => {
    const { request } = fromCurl(cmd)
    expect(request.headers.find(h => h.key === 'X-System-Id')?.value).toBe('1')
  })

  it('round-trips through copy-as-curl and re-import', () => {
    const draft: DraftRequest = {
      id: 'd1', folderId: null, name: 'req', method: 'POST',
      url: 'http://api.example.com/x',
      headers: [{ id: 'h1', key: 'X-Content-Si', value: '', enabled: true }],
      params: [],
      body: { mode: 'none' },
      auth: { type: 'none' },
      scripts: { preRequest: '', postResponse: '' },
      settings: defaultRequestSettings()
    }
    const curl = draftToCurl(draft, [], [])
    // `Name;` form — a plain `Name: ` would make real curl REMOVE the header.
    expect(curl).toContain("-H 'X-Content-Si;'")
    const { request } = fromCurl(curl)
    expect(request.headers.find(h => h.key === 'X-Content-Si')?.value).toBe('')
  })
})

describe('fromCurl: unknown flag handling', () => {
  it('does not let an unknown flag swallow the URL', () => {
    const { request, warnings } = fromCurl('curl --http1.1 https://api.example.com/x')
    expect(request.url).toBe('https://api.example.com/x')
    expect(warnings.some(w => w.includes('--http1.1'))).toBe(true)
  })

  it('still consumes a plain value after an unknown flag', () => {
    const { request } = fromCurl('curl --connect-timeout 5 https://api.example.com/x')
    expect(request.url).toBe('https://api.example.com/x')
  })
})

describe('fromCurl: Windows CMD escaped commands', () => {
  const cmd = [
    'curl --url ^"http://example.test/api/v1/claim/message/query^" ^',
    '  -H ^"Content-Type: application/json^" ^',
    '  -b ^"SID=abc; X-System-Id=1^" ^',
    '  -H ^"businessKey: ^{^\\^"reportNo^\\^":^\\^"homePage^\\^"^}^" ^',
    '  --data-raw ^"^{^\\^"pageNum^\\^":1,^\\^"queryBean^\\^":^{}^}^" ^',
    '  --insecure'
  ].join('\n')

  it('parses ^-escaped quotes, CMD line continuations, and escaped JSON quotes', () => {
    const { request } = fromCurl(cmd)
    expect(request.url).toBe('http://example.test/api/v1/claim/message/query')
    expect(request.method).toBe('POST')
    const ct = request.headers.find(h => h.key === 'Content-Type')
    expect(ct?.value).toBe('application/json')
    const cookie = request.headers.find(h => h.key === 'Cookie')
    expect(cookie?.value).toBe('SID=abc; X-System-Id=1')
    const bk = request.headers.find(h => h.key === 'businessKey')
    expect(bk?.value).toBe('{"reportNo":"homePage"}')
    if (request.body.mode !== 'raw') throw new Error('expected raw body')
    expect(JSON.parse(request.body.rawText!)).toEqual({ pageNum: 1, queryBean: {} })
  })

  it('leaves POSIX commands containing a bare ^ untouched', () => {
    const { request } = fromCurl('curl "https://api.example.com/x^y"')
    expect(request.url).toBe('https://api.example.com/x^y')
  })

  it('preserves quotes in DevTools-style CMD bodies (inner ^" literals)', () => {
    const cmd = [
      'curl ^"http://example.test/api^" ^',
      '  -X ^"POST^" ^',
      '  -H ^"Content-Type: application/json^" ^',
      '  --data-raw ^"{^"name^":^"abc^"}^"'
    ].join('\n')
    const { request } = fromCurl(cmd)
    expect(request.url).toBe('http://example.test/api')
    expect(request.method).toBe('POST')
    const ct = request.headers.find(h => h.key === 'Content-Type')
    expect(ct?.value).toBe('application/json')
    if (request.body.mode !== 'raw') throw new Error('expected raw body')
    expect(JSON.parse(request.body.rawText!)).toEqual({ name: 'abc' })
  })
})

describe('fromCurl: JSON body beautification', () => {
  it('beautifies a minified JSON body on import', () => {
    const { request } = fromCurl(
      `curl -X POST -H 'Content-Type: application/json' -d '{"pageNum":1,"queryBean":{"kw":"a"}}' https://api.example.com/x`
    )
    if (request.body.mode !== 'raw') throw new Error('expected raw body')
    expect(request.body.rawType).toBe('json')
    expect(request.body.rawText).toBe('{\n  "pageNum": 1,\n  "queryBean": {\n    "kw": "a"\n  }\n}')
  })

  it('keeps an unparseable JSON body untouched (unquoted {{var}} placeholders)', () => {
    const raw = '{"kw":{{var}},"n":1}'
    const { request } = fromCurl(`curl -d '${raw}' https://api.example.com/x`)
    if (request.body.mode !== 'raw') throw new Error('expected raw body')
    expect(request.body.rawType).toBe('json')
    expect(request.body.rawText).toBe(raw)
  })
})

describe('fromCurl: -u credentials encoding', () => {
  it('encodes non-Latin1 credentials as UTF-8 base64 instead of throwing', () => {
    const { request } = fromCurl('curl -u "user:密码123" https://api.example.com/x')
    const auth = request.headers.find(h => h.key === 'Authorization')
    expect(auth).toBeDefined()
    // "Basic " + base64(utf8("user:密码123")) — verify round-trips.
    const decoded = new TextDecoder().decode(
      Uint8Array.from(atob(auth!.value.slice('Basic '.length)), c => c.charCodeAt(0))
    )
    expect(decoded).toBe('user:密码123')
  })
})

describe('inferBody: urlencoded decoding', () => {
  const ct = [{ id: '1', key: 'Content-Type', value: 'application/x-www-form-urlencoded', enabled: true }]

  it('decodes normal percent-encoding into rows', () => {
    const body = inferBody(ct, 'a=1&b=hello%20world', true)
    if (body.mode !== 'urlencoded') throw new Error('expected urlencoded')
    expect(body.urlencoded!.find(r => r.key === 'b')?.value).toBe('hello world')
  })

  it('falls back to the raw token when a bare % makes decoding throw', () => {
    const body = inferBody(ct, 'note=50% off', true)
    if (body.mode !== 'urlencoded') throw new Error('expected urlencoded')
    expect(body.urlencoded!.find(r => r.key === 'note')?.value).toBe('50% off')
  })
})

describe('classifyFetchError: privileged vs direct fetch', () => {
  const err = { name: 'TypeError', message: 'Failed to fetch' }

  it('direct fetch on a public host classifies as CORS', () => {
    const r = classifyFetchError(err, 'https://api.example.com/x')
    expect(r.kind).toBe('cors')
  })

  it('privileged (service worker) fetch never classifies as CORS', () => {
    const r = classifyFetchError(err, 'https://api.example.com/x', { privileged: true })
    expect(r.kind).toBe('connect')
    expect(r.message).not.toMatch(/CORS/i)
  })

  it('localhost failures stay connectivity hints in both modes', () => {
    for (const privileged of [false, true]) {
      const r = classifyFetchError(err, 'http://localhost:3000/x', { privileged })
      expect(r.kind).toBe('connect')
      expect(r.message).toContain('localhost')
    }
  })

  it('keeps the richer classifications for non-generic messages', () => {
    expect(classifyFetchError({ message: 'dns ENOTFOUND api.example.com' }, 'https://api.example.com').kind).toBe('dns')
    expect(classifyFetchError({ message: 'ssl handshake failed' }, 'https://api.example.com').kind).toBe('tls')
    expect(classifyFetchError({ message: 'network timeout reached' }, 'https://api.example.com').kind).toBe('timeout')
    expect(classifyFetchError({ name: 'AbortError', message: 'aborted' }, 'https://api.example.com').kind).toBe('aborted')
  })
})
