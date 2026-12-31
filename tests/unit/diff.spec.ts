import { describe, it, expect } from 'vitest'
import { diffLines, diffText } from '../../src/core/diff'

describe('diffLines', () => {
  it('identical inputs produce same-only lines', () => {
    const out = diffLines(['a', 'b'], ['a', 'b'])
    expect(out.every(l => l.type === 'same')).toBe(true)
    expect(out.map(l => l.text)).toEqual(['a', 'b'])
  })

  it('marks removed and added lines', () => {
    const out = diffLines(['a', 'old', 'c'], ['a', 'new', 'c'])
    expect(out.filter(l => l.type === 'del').map(l => l.text)).toEqual(['old'])
    expect(out.filter(l => l.type === 'add').map(l => l.text)).toEqual(['new'])
    expect(out.filter(l => l.type === 'same').map(l => l.text)).toEqual(['a', 'c'])
  })

  it('handles pure insertion and deletion', () => {
    expect(diffLines(['a'], ['a', 'b']).filter(l => l.type === 'add')).toHaveLength(1)
    expect(diffLines(['a', 'b'], ['a']).filter(l => l.type === 'del')).toHaveLength(1)
  })

  it('preserves order for interleaved changes', () => {
    const out = diffLines(['x', '1', 'y', '2', 'z'], ['x', '10', 'y', '20', 'z'])
    expect(out.map(l => l.text)).toEqual(['x', '1', '10', 'y', '2', '20', 'z'])
    expect(out.map(l => l.type)).toEqual(['same', 'del', 'add', 'same', 'del', 'add', 'same'])
  })
})

describe('diffText', () => {
  it('keeps common prefix/suffix as same lines around the changed middle', () => {
    const old = ['{', '  "a": 1', '}'].join('\n')
    const now = ['{', '  "a": 2', '}'].join('\n')
    const { lines } = diffText(old, now)
    expect(lines[0]).toEqual({ type: 'same', text: '{' })
    expect(lines.at(-1)).toEqual({ type: 'same', text: '}' })
    expect(lines.some(l => l.type === 'del')).toBe(true)
    expect(lines.some(l => l.type === 'add')).toBe(true)
  })

  it('caps huge middles instead of blowing up the DP', () => {
    const pad = (n: number, prefix = 'line') => Array.from({ length: n }, (_, i) => `${prefix}-${i}`)
    const old = pad(5000).join('\n')
    // Insert a line in the MIDDLE so prefix/suffix trimming leaves a huge
    // middle that exercises the cap.
    const now = [...pad(2500), 'inserted', ...pad(2500, 'old')].join('\n')
    const { lines, truncated } = diffText(old, now)
    expect(truncated).toBe(true)
    expect(lines.some(l => l.text === '…')).toBe(true)
    expect(lines.some(l => l.type === 'add' && l.text === 'inserted')).toBe(true)
  })
})
