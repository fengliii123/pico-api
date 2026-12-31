import { describe, it, expect } from 'vitest'
import { parseInsomniaExport, looksLikeInsomniaExport } from '../../src/core/insomnia'
import { parseHarImport, looksLikeHar } from '../../src/core/har'

const INSOMNIA = JSON.stringify({
  resources: [
    { _type: 'workspace', _id: 'wrk_1' },
    { _type: 'folder', _id: 'fld_1', parentId: 'wrk_1', name: 'Auth' },
    { _type: 'folder', _id: 'fld_2', parentId: 'fld_1', name: 'OAuth' },
    {
      _type: 'request', _id: 'req_1', parentId: 'fld_2', name: 'Token',
      method: 'POST', url: 'https://api.example.com/oauth/token',
      headers: [{ name: 'Accept', value: 'application/json', disabled: false }],
      authentication: {
        type: 'oauth2', grantType: 'client_credentials',
        accessTokenUrl: 'https://auth.example.com/token',
        clientId: 'cid', clientSecret: 'csecret', scope: 'read'
      },
      body: { mimeType: 'application/x-www-form-urlencoded', params: [{ name: 'a', value: '1', disabled: false }] }
    },
    {
      _type: 'request', _id: 'req_2', parentId: 'wrk_1', name: 'Get user',
      method: 'GET', url: 'https://api.example.com/users/1',
      headers: [],
      authentication: { type: 'bearer', token: 't0k' },
      body: { mimeType: 'application/json', text: '{"x":1}' }
    }
  ]
})

describe('parseInsomniaExport', () => {
  it('detects the export format', () => {
    expect(looksLikeInsomniaExport(JSON.parse(INSOMNIA))).toBe(true)
    expect(looksLikeInsomniaExport({ item: [] })).toBe(false)
  })

  it('builds nested folder tags via parentId chains', () => {
    const res = parseInsomniaExport(INSOMNIA)
    const tags = res.operations.map(o => o.tag)
    expect(tags).toContain('Auth/OAuth')
    expect(tags).toContain('')
  })

  it('maps body, headers, and oauth2 client credentials auth', () => {
    const res = parseInsomniaExport(INSOMNIA)
    const token = res.operations.find(o => o.request.name === 'Token')!.request
    expect(token.method).toBe('POST')
    expect(token.body.mode).toBe('urlencoded')
    expect(token.body.urlencoded?.[0]).toMatchObject({ key: 'a', value: '1', enabled: true })
    expect(token.auth).toMatchObject({ type: 'oauth2', tokenUrl: 'https://auth.example.com/token', clientId: 'cid', scope: 'read' })
    expect(token.headers[0]).toMatchObject({ key: 'Accept', enabled: true })

    const getUser = res.operations.find(o => o.request.name === 'Get user')!.request
    expect(getUser.auth).toMatchObject({ type: 'bearer', token: 't0k' })
    expect(getUser.body.mode).toBe('raw')
    expect(getUser.body.rawType).toBe('json')
  })

  it('warns and drops auth for unsupported oauth2 grants', () => {
    const doc = JSON.parse(INSOMNIA)
    const tokenReq = doc.resources.find((r: any) => r._id === 'req_1')
    tokenReq.authentication = { type: 'oauth2', grantType: 'authorization_code' }
    const res = parseInsomniaExport(JSON.stringify(doc))
    expect(res.operations.find(o => o.request.name === 'Token')!.request.auth).toEqual({ type: 'none' })
    expect(res.warnings.join(' ')).toContain('authorization_code')
  })
})

const HAR = JSON.stringify({
  log: {
    entries: [
      {
        request: {
          method: 'POST',
          url: 'https://api.example.com/v1/orders',
          headers: [{ name: 'Content-Type', value: 'application/json' }],
          queryString: [],
          cookies: [{ name: 'sid', value: 'x' }],
          postData: { mimeType: 'application/json', text: '{"id":7}' }
        }
      },
      {
        request: {
          method: 'GET',
          url: 'https://api.example.com/v1/orders?page=1',
          headers: [],
          queryString: [{ name: 'page', value: '1' }],
          cookies: []
        }
      },
      {
        request: {
          method: 'POST',
          url: 'https://other.example.org/login',
          headers: [],
          queryString: [],
          cookies: [],
          postData: {
            mimeType: 'application/x-www-form-urlencoded',
            params: [{ name: 'user', value: 'u1' }]
          }
        }
      }
    ]
  }
})

describe('parseHarImport', () => {
  it('detects the HAR shape', () => {
    expect(looksLikeHar(JSON.parse(HAR))).toBe(true)
    expect(looksLikeHar({ resources: [] })).toBe(false)
  })

  it('groups entries under their URL host and names them method + path', () => {
    const res = parseHarImport(HAR)
    expect(res.operations.map(o => o.tag)).toEqual(['api.example.com', 'api.example.com', 'other.example.org'])
    expect(res.operations[0].request.name).toBe('POST /v1/orders')
    // Same path as the second entry? No — different query, but the name
    // collides with the first; the dedupe suffix kicks in.
    expect(res.operations[1].request.name).toBe('GET /v1/orders')
  })

  it('rebuilds the query string only when the URL lacks it', () => {
    const res = parseHarImport(HAR)
    expect(res.operations[1].request.url).toBe('https://api.example.com/v1/orders?page=1')
    expect(res.operations[1].request.params[0]).toMatchObject({ key: 'page', value: '1' })
  })

  it('maps postData by mime type', () => {
    const res = parseHarImport(HAR)
    expect(res.operations[0].request.body.mode).toBe('raw')
    expect(res.operations[0].request.body.rawType).toBe('json')
    expect(res.operations[2].request.body.mode).toBe('urlencoded')
  })

  it('warns once about HAR cookie entries', () => {
    const res = parseHarImport(HAR)
    const cookieWarnings = res.warnings.filter(w => w.includes('cookie'))
    expect(cookieWarnings).toHaveLength(1)
  })
})
