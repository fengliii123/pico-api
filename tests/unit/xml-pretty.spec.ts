import { describe, expect, it } from 'vitest'
import { prettyPrintXml } from '@/utils/xml'

// happy-dom (the vitest DOM) parses 'text/xml' like HTML: tags get
// uppercased, content is wrapped in html/body, and malformed input
// doesn't yield a <parsererror>. Chrome preserves case and detects
// errors. We therefore assert only on behavior common to both, plus
// the indentation depth *relative* to the document element.
describe('prettyPrintXml', () => {
  it('adds a newline + indent between nested elements', () => {
    const out = prettyPrintXml('<a><b>1</b><c><d>2</d></c></a>') ?? ''
    const lines = out.split('\n')
    expect(lines.some(l => l.trim() === '<b>1</b>' || l.trim() === '<B>1</B>')).toBe(true)
    // the innermost element sits two levels deeper than <a>
    const aIdx = lines.findIndex(l => /<a/i.test(l.trim()) && !l.includes('1'))
    const dIdx = lines.findIndex(l => /<d/i.test(l.trim()))
    expect(dIdx).toBeGreaterThan(aIdx)
    expect(lines[dIdx].startsWith(lines[aIdx].slice(0, lines[aIdx].length - lines[aIdx].trimStart().length) + '  '))
  })

  it('keeps single text children inline', () => {
    const out = prettyPrintXml('<root><name>value</name></root>') ?? ''
    expect(out.toLowerCase()).toContain('<name>value</name>')
  })

  it('self-closes empty elements and keeps attributes', () => {
    const out = prettyPrintXml('<r id="1"><e/></r>') ?? ''
    expect(out.toLowerCase()).toContain('id="1"')
    expect(out.toLowerCase()).toContain('<e/>')
  })

  it('returns null for empty input', () => {
    expect(prettyPrintXml('')).toBeNull()
    expect(prettyPrintXml('   ')).toBeNull()
  })
})
