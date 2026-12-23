// Headers Chrome's network stack refuses to deliver from an extension
// service-worker fetch, and the declarativeNetRequest workaround.
//
// Verified empirically (Chromium 151, unpacked extension + echo server):
//   - Origin: setting it via fetch RequestInit headers WORKS as-is.
//   - Cookie / Referer: silently dropped on the wire — fetch headers have
//     no effect at all.
//   - User-Agent: silently REPLACED by the browser's own UA.
// Replay of a "copy as cURL" is dead without the session cookie, so the
// service worker registers a session-scoped DNR `modifyHeaders` rule right
// before the fetch and removes it when the request settles — the same
// network-layer approach curl-replay extensions use.

// Lowercased names that must travel via DNR instead of fetch headers.
export const STRIPPED_BY_NETWORK_STACK: ReadonlySet<string> = new Set([
  'cookie',
  'referer',
  'user-agent'
])

const CANONICAL_NAME: Record<string, string> = {
  cookie: 'Cookie',
  referer: 'Referer',
  'user-agent': 'User-Agent'
}

// chrome.declarativeNetRequest.Rule, narrowed to the one shape we emit.
export interface DnrModifyHeadersRule {
  id: number
  priority: number
  condition: {
    // urlFilter anchors on the full URL start ('|' + href). URL.href is
    // always ASCII (non-ASCII path/query get percent-encoded, hosts get
    // punycoded), so it satisfies urlFilter's ASCII-only constraint.
    urlFilter: string
    resourceTypes: string[]
  }
  action: {
    type: 'modifyHeaders'
    requestHeaders: Array<{ header: string; operation: 'set'; value: string }>
  }
}

// Resource type of a service-worker-initiated fetch. Verified: a rule with
// this type matches the SW fetch (no tab, no frame involved).
const SW_REQUEST_RESOURCE_TYPE = 'xmlhttprequest'

// Build the session rule that re-injects Cookie / Referer / User-Agent for
// one outgoing request. Returns null when none of the stripped headers are
// present. Case-insensitive duplicates resolve last-wins and empty values
// are skipped (mirroring fetch's Headers model); output order is fixed
// regardless of input key order.
export function buildStrippedHeaderRule(
  id: number,
  url: string,
  headers: Record<string, string>
): DnrModifyHeadersRule | null {
  const requestHeaders: DnrModifyHeadersRule['action']['requestHeaders'] = []
  for (const [lower, canonical] of Object.entries(CANONICAL_NAME)) {
    let value: string | undefined
    for (const [k, v] of Object.entries(headers)) {
      if (k.toLowerCase() !== lower || !v) continue
      value = v
    }
    if (value !== undefined) {
      requestHeaders.push({ header: canonical, operation: 'set', value })
    }
  }
  if (requestHeaders.length === 0) return null

  return {
    id,
    priority: 1,
    condition: { urlFilter: '|' + new URL(url).href, resourceTypes: [SW_REQUEST_RESOURCE_TYPE] },
    action: { type: 'modifyHeaders', requestHeaders }
  }
}