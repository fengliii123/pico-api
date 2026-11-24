// Indenting XML pretty-printer. XMLSerializer.serializeToString emits
// everything on one line — useless as a "pretty" view — so we walk the
// DOM ourselves.

const ELEMENT = 1
const TEXT = 3

function formatElement(el: Element, depth: number): string {
  const pad = '  '.repeat(depth)
  const attrs = Array.from(el.attributes)
    .map(a => ` ${a.name}="${a.value}"`)
    .join('')
  const children = Array.from(el.childNodes).filter(n =>
    n.nodeType === ELEMENT ||
    (n.nodeType === TEXT && (n.nodeValue?.trim() ?? '') !== '')
  )
  if (children.length === 0) return `${pad}<${el.tagName}${attrs}/>`
  // A single text child stays inline — <name>value</name> reads better
  // than a three-line spread.
  if (children.length === 1 && children[0].nodeType === TEXT) {
    return `${pad}<${el.tagName}${attrs}>${children[0].nodeValue!.trim()}</${el.tagName}>`
  }
  const inner = children
    .map(n => n.nodeType === ELEMENT
      ? formatElement(n as Element, depth + 1)
      : '  '.repeat(depth + 1) + (n.nodeValue?.trim() ?? ''))
    .join('\n')
  return `${pad}<${el.tagName}${attrs}>\n${inner}\n${pad}</${el.tagName}>`
}

// Returns pretty-printed XML, or null when the text isn't well-formed XML
// (DOMParser reports parse errors as a <parsererror> document).
export function prettyPrintXml(text: string): string | null {
  if (!text.trim()) return null
  const doc = new DOMParser().parseFromString(text, 'text/xml')
  if (doc.querySelector('parsererror')) return null
  if (!doc.documentElement) return null
  return formatElement(doc.documentElement, 0)
}
