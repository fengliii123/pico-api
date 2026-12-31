import { describe, it, expect } from 'vitest'
import { serializeBody } from '../../src/core/body'
import { processHeaders } from '../../src/core/headers'
import { exportPostmanCollection } from '../../src/core/postman/export'
import { parsePostmanCollection } from '../../src/core/postman/import'
import type { SavedRequest } from '../../src/core/types'

const gqlBody = {
  mode: 'graphql' as const,
  graphqlQuery: 'query GetUser($id: ID!) { user(id: $id) { id name } }',
  graphqlVariables: '{\n  "id": "1"\n}'
}

describe('graphql body serialization', () => {
  it('builds the { query, variables } JSON envelope', () => {
    const s = serializeBody(gqlBody)
    expect(JSON.parse(s as string)).toEqual({
      query: gqlBody.graphqlQuery,
      variables: { id: '1' }
    })
  })

  it('empty query serializes to undefined (no body sent)', () => {
    expect(serializeBody({ mode: 'graphql', graphqlQuery: '   ' })).toBeUndefined()
  })

  it('unparseable variables degrade to {} instead of breaking the envelope', () => {
    const s = serializeBody({ mode: 'graphql', graphqlQuery: '{ x }', graphqlVariables: '{oops' })
    expect(JSON.parse(s as string)).toEqual({ query: '{ x }', variables: {} })
  })

  it('missing variables field yields variables: {}', () => {
    const s = serializeBody({ mode: 'graphql', graphqlQuery: '{ x }' })
    expect(JSON.parse(s as string)).toEqual({ query: '{ x }', variables: {} })
  })
})

describe('graphql auto Content-Type', () => {
  it('injects application/json unless the user set one', () => {
    const { headers } = processHeaders([], gqlBody)
    expect(headers['Content-Type']).toContain('application/json')

    const userCt = [{ id: 'h1', key: 'Content-Type', value: 'application/graphql', enabled: true }]
    const { headers: h2 } = processHeaders(userCt, gqlBody)
    expect(h2['Content-Type']).toBe('application/graphql')
  })
})

describe('postman graphql round-trip', () => {
  it('imports body.graphql into graphql mode (no more empty downgrade)', () => {
    const raw = JSON.stringify({
      info: { name: 'gql', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
      item: [{
        name: 'GetUser',
        request: {
          method: 'POST',
          url: { raw: 'http://x/graphql' },
          body: { mode: 'graphql', query: 'query { user { id } }', variables: { id: 7 } }
        }
      }]
    })
    const res = parsePostmanCollection(raw)
    expect(res.warnings.join(' ')).not.toContain('GraphQL')
    const body = res.requests[0].body
    expect(body.mode).toBe('graphql')
    expect(body.graphqlQuery).toBe('query { user { id } }')
    expect(JSON.parse(body.graphqlVariables ?? '')).toEqual({ id: 7 })
  })

  it('exports graphql mode back to body.graphql', () => {
    const request = {
      id: 'r1', folderId: null, order: 0, name: 'GetUser', method: 'POST', url: 'http://x/graphql',
      headers: [], params: [], body: gqlBody,
      auth: { type: 'none' },
      scripts: { preRequest: '', postResponse: '' },
      settings: { timeout: 0, followRedirects: true, maxResponseSize: 0 },
      createdAt: 0, updatedAt: 0
    } as SavedRequest
    const item = JSON.parse(exportPostmanCollection({ scope: 'collection', requests: [request], folders: [] })).item[0]
    expect(item.request.body.mode).toBe('graphql')
    expect(item.request.body.query).toBe(gqlBody.graphqlQuery)
    expect(item.request.body.variables).toEqual({ id: '1' })
  })
})
