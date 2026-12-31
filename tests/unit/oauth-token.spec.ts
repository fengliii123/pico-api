import { describe, it, expect, vi, beforeEach } from 'vitest'
import { parseTokenResponse, getAccessToken, clearTokenCache, tokenCacheKey } from '../../src/core/oauth'

vi.mock('../../src/core/http', () => ({
  execute: vi.fn()
}))

import { execute } from '../../src/core/http'
const mockExecute = vi.mocked(execute)

const creds = {
  tokenUrl: 'https://auth.example.com/token',
  clientId: 'id-1',
  clientSecret: 'secret-1',
  scope: 'read'
}

describe('parseTokenResponse', () => {
  it('extracts token and expires_in from a 200 response', () => {
    const r = parseTokenResponse(200, JSON.stringify({ access_token: 'tok', expires_in: 120 }))
    expect(r).toEqual({ token: 'tok', expiresIn: 120 })
  })

  it('defaults expires_in when absent', () => {
    expect(parseTokenResponse(200, JSON.stringify({ access_token: 'tok' })).expiresIn).toBe(3600)
  })

  it('throws with the provider error detail on HTTP errors', () => {
    expect(() => parseTokenResponse(400, JSON.stringify({ error: 'invalid_client', error_description: 'bad creds' })))
      .toThrow(/400 — invalid_client bad creds/)
  })

  it('throws on non-JSON responses', () => {
    expect(() => parseTokenResponse(200, '<html>gateway</html>')).toThrow(/not JSON/)
  })

  it('throws when access_token is missing', () => {
    expect(() => parseTokenResponse(200, JSON.stringify({ token_type: 'Bearer' }))).toThrow(/access_token/)
  })
})

describe('getAccessToken cache', () => {
  beforeEach(() => {
    clearTokenCache()
    mockExecute.mockReset()
    mockExecute.mockResolvedValue({
      status: 200,
      body: { blob: new Blob(), text: JSON.stringify({ access_token: 'tok-1', expires_in: 3600 }) }
    } as any)
  })

  function lastTokenRequest(): any {
    const req = mockExecute.mock.calls.at(-1)?.[0] as any
    return req
  }

  it('posts client credentials with Basic auth over UTF-8', async () => {
    await getAccessToken(creds)
    const req = lastTokenRequest()
    expect(req.method).toBe('POST')
    expect(req.url).toBe(creds.tokenUrl)
    expect(req.headers['Content-Type']).toContain('application/x-www-form-urlencoded')
    expect(req.body).toContain('grant_type=client_credentials')
    expect(req.body).toContain('scope=read')
    const expected = 'Basic ' + Buffer.from('id-1:secret-1').toString('base64')
    expect(req.headers.Authorization).toBe(expected)
  })

  it('caches per credentials — a second call does not re-fetch', async () => {
    await getAccessToken(creds)
    await getAccessToken(creds)
    expect(mockExecute).toHaveBeenCalledTimes(1)
  })

  it('different credentials produce different cache keys and re-fetch', async () => {
    await getAccessToken(creds)
    await getAccessToken({ ...creds, clientId: 'id-2' })
    expect(mockExecute).toHaveBeenCalledTimes(2)
  })

  it('tokens near expiry are not reused (60s skew)', async () => {
    mockExecute.mockResolvedValue({
      status: 200,
      body: { blob: new Blob(), text: JSON.stringify({ access_token: 'short-lived', expires_in: 30 }) }
    } as any)
    await getAccessToken(creds)
    await getAccessToken(creds)
    // expires_in=30s < 60s skew → immediately stale → refetched
    expect(mockExecute).toHaveBeenCalledTimes(2)
  })

  it('clearTokenCache forces a refetch', async () => {
    await getAccessToken(creds)
    clearTokenCache()
    await getAccessToken(creds)
    expect(mockExecute).toHaveBeenCalledTimes(2)
  })

  it('cache key separates by every credential dimension', () => {
    const a = tokenCacheKey({ ...creds, scope: 'read' })
    const b = tokenCacheKey({ ...creds, scope: 'write' })
    const c = tokenCacheKey({ ...creds, tokenUrl: 'https://other/token' })
    expect(new Set([a, b, c]).size).toBe(3)
  })
})
