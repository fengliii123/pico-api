import { describe, it, expect } from 'vitest'
import { buildStrippedHeaderRule, STRIPPED_BY_NETWORK_STACK } from '../../src/core/dnrHeaders'

const URL_ = 'http://127.0.0.1:8080/v1/promotion/downloadQrCodeZip'

describe('buildStrippedHeaderRule', () => {
  it('returns null when no stripped header is present', () => {
    expect(buildStrippedHeaderRule(1, URL_, { Accept: 'application/json', 'X-Content-Si': '' })).toBeNull()
  })

  it('returns null for empty header record', () => {
    expect(buildStrippedHeaderRule(1, URL_, {})).toBeNull()
  })

  it('builds a set-rule for a user Cookie', () => {
    const rule = buildStrippedHeaderRule(7, URL_, { Cookie: 'ATLANTIS_SESSION_ID=abc; X-System-Id=1' })
    expect(rule).not.toBeNull()
    expect(rule!.id).toBe(7)
    expect(rule!.priority).toBe(1)
    expect(rule!.condition.resourceTypes).toEqual(['xmlhttprequest'])
    expect(rule!.action.type).toBe('modifyHeaders')
    expect(rule!.action.requestHeaders).toEqual([
      { header: 'Cookie', operation: 'set', value: 'ATLANTIS_SESSION_ID=abc; X-System-Id=1' }
    ])
  })

  it('anchors urlFilter on the full URL start', () => {
    const rule = buildStrippedHeaderRule(1, URL_, { Referer: 'http://host/promotion' })
    expect(rule!.condition.urlFilter).toBe('|' + URL_)
  })

  it('keeps urlFilter ASCII by percent-encoding non-ASCII paths', () => {
    const rule = buildStrippedHeaderRule(1, 'http://127.0.0.1:8080/api/中文/查询?kw=测试', { Cookie: 'a=b' })
    expect(rule!.condition.urlFilter).toMatch(/^\|[\x21-\x7E]+$/)
    expect(rule!.condition.urlFilter).toContain(encodeURIComponent('中文'))
  })

  it('injects all three stripped headers with canonical names regardless of row casing', () => {
    const rule = buildStrippedHeaderRule(2, URL_, {
      'cookie': 'a=b',
      'USER-AGENT': 'UA/1',
      'Referer': 'http://host/page'
    })
    expect(rule!.action.requestHeaders).toEqual([
      { header: 'Cookie', operation: 'set', value: 'a=b' },
      { header: 'Referer', operation: 'set', value: 'http://host/page' },
      { header: 'User-Agent', operation: 'set', value: 'UA/1' }
    ])
  })

  it('skips empty values (an empty Cookie row is not a wire intent)', () => {
    const rule = buildStrippedHeaderRule(3, URL_, { Cookie: '', 'User-Agent': 'UA/1' })
    expect(rule!.action.requestHeaders).toEqual([{ header: 'User-Agent', operation: 'set', value: 'UA/1' }])
  })

  it('resolves case-insensitive duplicates last-wins, like fetch Headers', () => {
    const rule = buildStrippedHeaderRule(4, URL_, { Cookie: 'old=1', COOKIE: 'new=2' })
    expect(rule!.action.requestHeaders).toEqual([{ header: 'Cookie', operation: 'set', value: 'new=2' }])
  })

  it('passes non-stripped headers through untouched (Origin works as a plain fetch header)', () => {
    const rule = buildStrippedHeaderRule(5, URL_, { Origin: 'http://host', Cookie: 'a=b' })
    expect(rule!.action.requestHeaders).toEqual([{ header: 'Cookie', operation: 'set', value: 'a=b' }])
  })

  it('stripped-set matches exactly the three network-stack-stripped names', () => {
    expect([...STRIPPED_BY_NETWORK_STACK].sort()).toEqual(['cookie', 'referer', 'user-agent'])
  })
})