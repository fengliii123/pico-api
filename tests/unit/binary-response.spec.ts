// Binary response fidelity: streaming paths must preserve exact bytes
// (an Excel/ZIP payload decoded as UTF-8 text collapses invalid sequences
// to U+FFFD and the saved file won't open), and downloads must get a
// usable filename (vendor MIME types have no usable subtype extension).
import { describe, expect, it, afterEach } from 'vitest'
import { executeStreaming } from '@/core/http'
import type { NormalizedRequest } from '@/core/http'
import { classify, extensionFor, filenameFromContentDisposition, sniffExtension } from '@/core/mime'
import { bytesToBase64 } from '@/core/binaryTransport'

// Excel magic numbers: ZIP container "PK\x03\x04" plus bytes that are
// invalid UTF-8 — a text round-trip would corrupt them.
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

function binaryPayload(): Uint8Array {
  const head = [0x50, 0x4b, 0x03, 0x04, 0xd0, 0xcf, 0x11, 0xe0, 0xff, 0xfe, 0x00, 0x81]
  const bytes = new Uint8Array(head.length + 300)
  bytes.set(head)
  for (let i = head.length; i < bytes.length; i++) bytes[i] = (i * 7 + 13) & 0xff
  return bytes
}

function noopRequest(overrides: Partial<NormalizedRequest> = {}): NormalizedRequest {
  return {
    url: 'https://api.test/export.xlsx',
    method: 'GET',
    headers: {},
    body: undefined,
    settings: { timeout: 0, followRedirects: true, maxResponseSize: 0 },
    ...overrides
  }
}

afterEach(() => {
  delete (globalThis as any).chrome
  delete (globalThis as any).fetch
})

describe('core/mime extensionFor', () => {
  it('maps Office vendor types to real extensions', () => {
    expect(extensionFor(XLSX_MIME)).toBe('xlsx')
    expect(extensionFor('application/vnd.ms-excel')).toBe('xls')
    expect(extensionFor('application/vnd.openxmlformats-officedocument.wordprocessingml.document')).toBe('docx')
  })

  it('maps common types and strips parameters', () => {
    expect(extensionFor('text/plain; charset=utf-8')).toBe('txt')
    expect(extensionFor('text/csv')).toBe('csv')
    expect(extensionFor('application/pdf')).toBe('pdf')
    expect(extensionFor('image/svg+xml')).toBe('svg')
  })

  it('falls back to bin for unknown / empty / opaque types', () => {
    expect(extensionFor('application/x-custom-format')).toBe('bin')
    expect(extensionFor('application/octet-stream')).toBe('bin')
    expect(extensionFor('')).toBe('bin')
    expect(extensionFor(undefined)).toBe('bin')
  })
})

describe('core/mime sniffExtension', () => {
  // Concatenated ZIP-like bytes: magic + local-file-entry names. The
  // sniff only scans for the ASCII substrings, so real header structure
  // isn't needed here.
  function zipWith(...entryNames: string[]): Uint8Array {
    const enc = new TextEncoder()
    const parts = [enc.encode('PK\x03\x04'), ...entryNames.map(n => enc.encode(n))]
    const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0))
    let off = 0
    for (const p of parts) { out.set(p, off); off += p.length }
    return out
  }

  it('identifies common binary signatures', () => {
    const mk = (...head: number[]) => new Uint8Array(head)
    expect(sniffExtension(mk(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1))).toBe('xls') // legacy xls/doc
    expect(sniffExtension(mk(0x25, 0x50, 0x44, 0x46, 0x2d))).toBe('pdf')          // %PDF-
    expect(sniffExtension(mk(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a))).toBe('png')
    expect(sniffExtension(mk(0xff, 0xd8, 0xff, 0xe0))).toBe('jpg')
    expect(sniffExtension(mk(0x47, 0x49, 0x46, 0x38, 0x39))).toBe('gif')
    expect(sniffExtension(mk(0x1f, 0x8b, 0x08, 0x00))).toBe('gz')
  })

  it('identifies webp via the RIFF container offset', () => {
    const bytes = new Uint8Array(12)
    bytes.set([0x52, 0x49, 0x46, 0x46], 0)            // RIFF
    bytes.set([0x57, 0x45, 0x42, 0x50], 8)            // WEBP
    expect(sniffExtension(bytes)).toBe('webp')
  })

  it('maps OPC packages to the Office product via their entry folders', () => {
    const xlsx = zipWith('[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml')
    expect(sniffExtension(xlsx)).toBe('xlsx')
    const docx = zipWith('[Content_Types].xml', '_rels/.rels', 'word/document.xml')
    expect(sniffExtension(docx)).toBe('docx')
    const pptx = zipWith('[Content_Types].xml', '_rels/.rels', 'ppt/presentation.xml')
    expect(sniffExtension(pptx)).toBe('pptx')
  })

  it('reports non-Office ZIP containers as zip', () => {
    expect(sniffExtension(zipWith('META-INF/MANIFEST.MF', 'com/example/Main.class'))).toBe('zip')
    expect(sniffExtension(zipWith('some/random/entry.txt'))).toBe('zip')
  })

  it('returns null for text and unknown bytes', () => {
    expect(sniffExtension(new TextEncoder().encode('{"a":1}'))).toBe(null)
    expect(sniffExtension(new Uint8Array([1, 2, 3, 4]))).toBe(null)
    expect(sniffExtension(new Uint8Array([0x50]))).toBe(null)
    expect(sniffExtension(new Uint8Array(0))).toBe(null)
  })
})

describe('core/mime classify binary artifacts', () => {
  it('reclassifies mislabeled binary payloads as binary', () => {
    // U+FFFD: what a UTF-8 decode of an xlsx/zip produces.
    expect(classify('application/json', '{"data":"PK���"}')).toBe('binary')
    // Stray control byte (NUL) — never valid in a real text payload.
    expect(classify('text/plain', 'abc\u0000def')).toBe('binary')
    expect(classify('text/csv', 'a,b\u007fc')).toBe('binary')
  })

  it('keeps real text payloads as text even with non-ASCII content', () => {
    expect(classify('application/json', '{"name":"张三","city":"北京"}')).toBe('json')
    expect(classify('text/csv', '姓名,城市\n张三,北京')).toBe('text')
    expect(classify('application/json', '{"a":1}')).toBe('json')
    expect(classify('text/event-stream', 'data: hello\n\n')).toBe('text')
  })
})

describe('core/mime filenameFromContentDisposition', () => {
  it('parses quoted and bare filenames', () => {
    expect(filenameFromContentDisposition('attachment; filename="report.xlsx"')).toBe('report.xlsx')
    expect(filenameFromContentDisposition('attachment; filename=report.xlsx')).toBe('report.xlsx')
    expect(filenameFromContentDisposition('attachment; filename = "data 2026.csv"')).toBe('data 2026.csv')
  })

  it('decodes the RFC 5987 extended form as UTF-8', () => {
    expect(filenameFromContentDisposition("attachment; filename*=UTF-8''%E6%8A%A5%E8%A1%A8.xlsx")).toBe('报表.xlsx')
  })

  it('prefers the extended form over the ASCII fallback', () => {
    expect(
      filenameFromContentDisposition("attachment; filename=export.xlsx; filename*=UTF-8''%E6%8A%A5%E8%A1%A8.xlsx")
    ).toBe('报表.xlsx')
  })

  it('returns null without a usable filename', () => {
    expect(filenameFromContentDisposition('attachment')).toBe(null)
    expect(filenameFromContentDisposition(null)).toBe(null)
    expect(filenameFromContentDisposition('attachment; filename="  "')).toBe(null)
  })

  it('neutralizes path separators', () => {
    const name = filenameFromContentDisposition('attachment; filename="../../evil.txt"')
    expect(name).not.toContain('/')
    expect(name).not.toContain('\\')
  })
})

describe('executeStreamingDirect keeps binary bytes exact', () => {
  it('rebuilds the Blob from raw bytes, not decoded text', async () => {
    const bytes = binaryPayload()
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        // Split mid-run so the text decode state carries across chunks.
        controller.enqueue(bytes.slice(0, 5))
        controller.enqueue(bytes.slice(5))
        controller.close()
      }
    })
    ;(globalThis as any).fetch = async () => ({
      status: 200,
      statusText: 'OK',
      body: stream,
      headers: {
        forEach: (cb: (v: string, k: string) => void) => cb(XLSX_MIME, 'content-type'),
        get: (k: string) => (k.toLowerCase() === 'content-type' ? XLSX_MIME : null)
      }
    })

    const chunks: string[] = []
    const result = await executeStreaming(noopRequest(), { onChunk: (t) => chunks.push(t) })

    const received = new Uint8Array(await result.body.blob.arrayBuffer())
    expect(received.byteLength).toBe(bytes.byteLength)
    expect(Array.from(received)).toEqual(Array.from(bytes))
    expect(result.mime).toBe(XLSX_MIME)
    // Live display still receives decodable text (lossy for binary is fine).
    expect(chunks.length).toBe(2)
    expect(chunks.every(c => typeof c === 'string')).toBe(true)
  })

  it('truncates on the byte cap and keeps the kept bytes exact', async () => {
    const bytes = binaryPayload()
    // maxResponseBytes is MB * 1 MiB and the smallest settable value is
    // 1 MB — pad the payload to 1 MiB + 1 byte so the cap lands strictly
    // inside the single chunk.
    const padded = new Uint8Array(1024 * 1024 + 1)
    padded.set(bytes)
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(padded)
        controller.close()
      }
    })
    ;(globalThis as any).fetch = async () => ({
      status: 200,
      statusText: 'OK',
      body: stream,
      headers: {
        forEach: (cb: (v: string, k: string) => void) => cb(XLSX_MIME, 'content-type'),
        get: (k: string) => (k.toLowerCase() === 'content-type' ? XLSX_MIME : null)
      }
    })

    const result = await executeStreaming(noopRequest({ settings: { timeout: 0, followRedirects: true, maxResponseSize: 1 } }), {
      onChunk: () => {}
    })

    expect(result.body.blob.size).toBe(1024 * 1024)
    const received = new Uint8Array(await result.body.blob.arrayBuffer())
    expect(Array.from(received.slice(0, bytes.byteLength))).toEqual(Array.from(bytes))
    expect(result.body.text).toContain('truncated')
  })
})

describe('executeStreamingViaBridge keeps binary bytes exact', () => {
  it('decodes base64 chunks and rebuilds the Blob byte-exactly', async () => {
    const bytes = binaryPayload()
    const part1 = bytes.slice(0, 5)
    const part2 = bytes.slice(5)

    let deliver: (msg: any) => void = () => {}
    let disconnectListener: (() => void) | null = null
    const port = {
      onMessage: { addListener: (fn: (m: any) => void) => { deliver = fn } },
      onDisconnect: { addListener: (fn: () => void) => { disconnectListener = fn } },
      postMessage: () => {},
      disconnect: () => {}
    }
    ;(globalThis as any).chrome = {
      runtime: {
        id: 'test-extension-id',
        connect: () => port,
        sendMessage: (_msg: any, cb: (r: any) => void) => cb({ ok: true })
      }
    }

    const chunks: string[] = []
    const promise = executeStreaming(noopRequest(), { onChunk: (t) => chunks.push(t) })
    // executeStreamingViaBridge is async — the port listener registers a
    // microtask later. Flush the task queue before delivering messages.
    await new Promise(r => setTimeout(r, 0))

    deliver({ type: 'headers', headers: [['content-type', XLSX_MIME]], status: 200, statusText: 'OK' })
    deliver({ type: 'chunk', b64: bytesToBase64(part1) })
    deliver({ type: 'chunk', b64: bytesToBase64(part2) })
    deliver({ type: 'done', mime: XLSX_MIME, time: 12, truncated: false })

    const result = await promise
    void disconnectListener

    const received = new Uint8Array(await result.body.blob.arrayBuffer())
    expect(Array.from(received)).toEqual(Array.from(bytes))
    expect(result.body.blob.size).toBe(bytes.byteLength)
    expect(result.mime).toBe(XLSX_MIME)
    expect(result.status).toBe(200)
    expect(chunks.length).toBe(2)
  })

  it('appends the truncation notice when the SW reports a capped stream', async () => {
    let deliver: (msg: any) => void = () => {}
    const port = {
      onMessage: { addListener: (fn: (m: any) => void) => { deliver = fn } },
      onDisconnect: { addListener: () => {} },
      postMessage: () => {},
      disconnect: () => {}
    }
    ;(globalThis as any).chrome = {
      runtime: {
        id: 'test-extension-id',
        connect: () => port,
        sendMessage: (_msg: any, cb: (r: any) => void) => cb({ ok: true })
      }
    }

    const promise = executeStreaming(noopRequest(), { onChunk: () => {} })
    await new Promise(r => setTimeout(r, 0))
    deliver({ type: 'headers', headers: [['content-type', XLSX_MIME]], status: 200, statusText: 'OK' })
    deliver({ type: 'chunk', b64: bytesToBase64(new Uint8Array([0x50, 0x4b, 0xff, 0xfe])) })
    deliver({ type: 'done', mime: XLSX_MIME, time: 5, truncated: true })

    const result = await promise
    expect(result.body.blob.size).toBe(4)
    expect(result.body.text).toContain('truncated')
  })
})