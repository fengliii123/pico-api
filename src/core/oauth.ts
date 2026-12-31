// OAuth 2.0 client credentials (RFC 6749 §4.4) — the minimal grant that
// covers machine-to-machine API testing without any interactive flow.
//
// Token requests reuse the regular request transport (`execute`), so in the
// extension they ride the service-worker bridge and get the same CORS
// bypass and error classification as API calls. Tokens live in an
// in-memory cache only — never persisted to disk.

import { bytesToBase64 } from './binaryTransport'
import { execute, type NormalizedRequest } from './http'
import { interpolate } from './variables'
import type { DraftRequest } from './types'

export interface OAuth2ClientCredentials {
  tokenUrl: string
  clientId: string
  clientSecret: string
  scope?: string
}

export class OAuthTokenError extends Error {}

export function tokenCacheKey(c: OAuth2ClientCredentials): string {
  return [c.tokenUrl, c.clientId, c.clientSecret, c.scope ?? ''].join('|')
}

// Parse a token-endpoint response. Throws OAuthTokenError with a
// transport-agnostic detail string; callers localize around it.
export function parseTokenResponse(status: number, text: string): { token: string; expiresIn: number } {
  let json: any
  try {
    json = JSON.parse(text)
  } catch {
    throw new OAuthTokenError(`HTTP ${status} — response is not JSON`)
  }
  if (status < 200 || status >= 300) {
    const detail = [json?.error, json?.error_description].filter(Boolean).join(' ')
    throw new OAuthTokenError(`HTTP ${status}${detail ? ` — ${detail}` : ''}`)
  }
  if (typeof json?.access_token !== 'string' || !json.access_token) {
    throw new OAuthTokenError('no access_token in token response')
  }
  const expiresIn = typeof json.expires_in === 'number' && json.expires_in > 0 ? json.expires_in : 3600
  return { token: json.access_token, expiresIn }
}

export async function fetchAccessToken(
  creds: OAuth2ClientCredentials,
  opts: { sendBrowserCookies?: boolean; signal?: AbortSignal } = {}
): Promise<{ token: string; expiresIn: number }> {
  const body = new URLSearchParams({ grant_type: 'client_credentials' })
  const scope = creds.scope?.trim()
  if (scope) body.set('scope', scope)
  // RFC 6749 §2.3.1: client auth via Basic over UTF-8 (btoa breaks on
  // non-Latin1 secrets).
  const basic = bytesToBase64(new TextEncoder().encode(`${creds.clientId}:${creds.clientSecret}`))
  const req: NormalizedRequest = {
    url: creds.tokenUrl,
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: `Basic ${basic}`
    },
    body: body.toString(),
    settings: { timeout: 0, followRedirects: true, maxResponseSize: 0 }
  }
  const res = await execute(req, { sendBrowserCookies: false, signal: opts.signal })
  return parseTokenResponse(res.status, res.body.text)
}

// In-memory token cache. Entries expire 60s before their real expiry so a
// token at the edge of its lifetime is never used on the wire.
const cache = new Map<string, { token: string; expiresAt: number }>()
const EXPIRY_SKEW_MS = 60_000

export async function getAccessToken(
  creds: OAuth2ClientCredentials,
  opts: { sendBrowserCookies?: boolean; signal?: AbortSignal } = {}
): Promise<string> {
  const key = tokenCacheKey(creds)
  const hit = cache.get(key)
  if (hit && Date.now() < hit.expiresAt) return hit.token
  const { token, expiresIn } = await fetchAccessToken(creds, opts)
  cache.set(key, { token, expiresAt: Date.now() + expiresIn * 1000 - EXPIRY_SKEW_MS })
  return token
}

export function clearTokenCache(): void {
  cache.clear()
}

// Shared by the main send path and the collection runner: resolve the
// draft's oauth2 credentials against the variable lookup, fetch a token,
// and return the draft with the runtime token attached. Throws
// OAuthTokenError('missing-fields') when required fields are blank after
// interpolation, and rethrows transport/parse errors as-is for the caller
// to localize.
export async function withOauth2Token(
  draft: DraftRequest,
  lookup: Map<string, string>,
  opts: { signal?: AbortSignal } = {}
): Promise<DraftRequest> {
  if (draft.auth?.type !== 'oauth2') return draft
  const a = draft.auth
  const creds = {
    tokenUrl: interpolate(a.tokenUrl ?? '', lookup),
    clientId: interpolate(a.clientId ?? '', lookup),
    clientSecret: interpolate(a.clientSecret ?? '', lookup),
    scope: interpolate(a.scope ?? '', lookup)
  }
  if (!creds.tokenUrl || !creds.clientId || !creds.clientSecret) {
    throw new OAuthTokenError('missing-fields')
  }
  const token = await getAccessToken(creds, opts)
  return { ...draft, auth: { ...a, token } }
}
