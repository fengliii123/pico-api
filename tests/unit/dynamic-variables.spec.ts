import { describe, it, expect } from 'vitest'
import { interpolate, applyVariables, findUnresolvedVariables, isDynamicVariable } from '../../src/core/variables'
import type { DraftRequest } from '../../src/core/types'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function draft(partial: Partial<DraftRequest>): DraftRequest {
  return {
    id: '', folderId: null, name: '', method: 'GET', url: '',
    headers: [], params: [],
    body: { mode: 'none' },
    auth: { type: 'none' },
    scripts: { preRequest: '', postResponse: '' },
    settings: { timeout: 0, followRedirects: true, maxResponseSize: 0 },
    ...partial
  } as DraftRequest
}

describe('field-level dynamic variables', () => {
  it('{{$timestamp}} resolves to UNIX epoch seconds (Postman semantics)', () => {
    const before = Math.floor(Date.now() / 1000)
    const v = Number(interpolate('{{ $timestamp }}', new Map()))
    expect(v).toBeGreaterThanOrEqual(before)
    expect(v).toBeLessThanOrEqual(before + 5)
  })

  it('{{$guid}} and {{$randomUUID}} produce v4 UUIDs', () => {
    expect(interpolate('{{$guid}}', new Map())).toMatch(UUID_RE)
    expect(interpolate('{{$randomUUID}}', new Map())).toMatch(UUID_RE)
  })

  it('{{$randomInt}} lands in 0..999', () => {
    for (let i = 0; i < 20; i++) {
      const v = Number(interpolate('{{$randomInt}}', new Map()))
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThan(1000)
    }
  })

  it('{{$isoTimestamp}} parses as an ISO date', () => {
    expect(Number.isNaN(Date.parse(interpolate('{{$isoTimestamp}}', new Map())))).toBe(false)
  })

  it('dynamic values differ between calls (fresh per send)', () => {
    const a = interpolate('{{$randomInt}}', new Map())
    const b = interpolate('{{$randomInt}}', new Map())
    expect(a).not.toBe(b)
  })

  it('dynamic beats a same-named user variable (cannot be shadowed)', () => {
    const lookup = new Map([['$timestamp', '999']])
    expect(interpolate('{{$timestamp}}', lookup)).not.toBe('999')
    expect(Number(interpolate('{{$timestamp}}', lookup))).not.toBeNaN()
  })

  it('unknown {{$foo}} stays literal', () => {
    expect(interpolate('{{$foo}}', new Map())).toBe('{{$foo}}')
    expect(isDynamicVariable('$foo')).toBe(false)
    expect(isDynamicVariable('$timestamp')).toBe(true)
  })

  it('interpolates inside a URL alongside regular variables', () => {
    const lookup = new Map([['host', 'example.com']])
    const out = interpolate('https://{{host}}/log?t={{$timestampMs}}', lookup)
    expect(out).toContain('https://example.com/log?t=')
    expect(Number(out.split('t=')[1])).not.toBeNaN()
  })

  it('applyVariables resolves dynamic variables even with an empty lookup', () => {
    const req = draft({ url: 'http://x/?t={{$timestamp}}' })
    const next = applyVariables(req, [], [])
    expect(next.url).not.toContain('{{')
  })

  it('applyVariables interpolates graphql body fields', () => {
    const req = draft({
      body: { mode: 'graphql', graphqlQuery: 'query { u(id: "{{uid}}") }', graphqlVariables: '{ "t": "{{$randomInt}}" }' }
    })
    const next = applyVariables(req, [{ key: 'uid', value: '42', enabled: true }], [])
    expect(next.body.graphqlQuery).toBe('query { u(id: "42") }')
    const vars = JSON.parse(next.body.graphqlVariables ?? '{}')
    expect(vars.t).not.toBe('{{$randomInt}}')
  })

  it('findUnresolvedVariables does not flag dynamic variables', () => {
    const req = draft({ url: 'http://x/?a={{missing}}&t={{$timestamp}}' })
    expect(findUnresolvedVariables(req, [], [])).toEqual(['missing'])
  })

  it('random person/place variables produce non-literal values', () => {
    for (const key of ['$randomFirstName', '$randomLastName', '$randomFullName', '$randomCity', '$randomCountry']) {
      const v = interpolate(`{{${key}}}`, new Map())
      expect(v).not.toBe(`{{${key}}}`)
      expect(v.length).toBeGreaterThan(0)
    }
  })

  it('$randomEmail looks like an email', () => {
    expect(interpolate('{{$randomEmail}}', new Map())).toMatch(/^[a-z]+\.[a-z]+@example\.com$/)
  })

  it('$randomBoolean is true or false', () => {
    expect(['true', 'false']).toContain(interpolate('{{$randomBoolean}}', new Map()))
  })
})
