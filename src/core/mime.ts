export type BodyKind = 'json' | 'html' | 'xml' | 'image' | 'pdf' | 'text' | 'binary'

// Heuristic: scan the first ~512 bytes of decoded text. If every byte is
// printable ASCII or common whitespace, treat as text (overriding the mime).
function looksLikeText(s: string | undefined): boolean {
  if (!s) return false
  const sample = s.slice(0, 512)
  if (!sample) return false
  for (let i = 0; i < sample.length; i++) {
    const c = sample.charCodeAt(i)
    // printable ASCII + tab/newline/CR
    if (c === 9 || c === 10 || c === 13) continue
    if (c < 32 || c === 127) return false
    // non-ASCII: latin-1 supplements are OK, anything above U+00FF is suspect
    if (c > 0x00ff) return false
  }
  return true
}

// Binary bytes decoded as text carry U+FFFD replacement chars (invalid
// UTF-8 sequences) and stray control bytes. Real text payloads (JSON/XML/
// HTML/CSV…) never contain either in practice — some servers mislabel
// binary exports (xlsx/zip) with a text Content-Type, and this is what
// tells them apart.
function hasBinaryArtifacts(s: string | undefined): boolean {
  if (!s) return false
  const sample = s.slice(0, 2048)
  for (let i = 0; i < sample.length; i++) {
    const c = sample.charCodeAt(i)
    if (c === 0xfffd) return true
    if ((c < 32 && c !== 9 && c !== 10 && c !== 13) || c === 127) return true
  }
  return false
}

export function classify(
  mime: string | null | undefined,
  bodyText?: string
): BodyKind {
  if (!mime) {
    return looksLikeText(bodyText) ? 'text' : 'binary'
  }
  const m = mime.toLowerCase()

  // Text-family mimes trust the body over the label: a "json" response
  // whose bytes don't decode as text is a mislabeled binary export.
  if (m.includes('json') || m.includes('javascript')) return hasBinaryArtifacts(bodyText) ? 'binary' : 'json'
  if (m.includes('html')) return hasBinaryArtifacts(bodyText) ? 'binary' : 'html'
  if (m.includes('xml')) return hasBinaryArtifacts(bodyText) ? 'binary' : 'xml'
  if (m.startsWith('image/')) return 'image'
  if (m.includes('pdf')) return 'pdf'
  if (m.startsWith('text/')) return hasBinaryArtifacts(bodyText) ? 'binary' : 'text'
  // Generic binary types: fall back to sniffing the body.
  if (m === 'application/octet-stream') {
    return looksLikeText(bodyText) ? 'text' : 'binary'
  }

  return 'binary'
}

// MIME → file extension for saving responses. Deriving the extension from
// the subtype (`mime.split('/')[1]`) breaks on vendor types: an Excel
// export would be saved as `response-<ts>.vnd.openxmlformats-officedocument.
// spreadsheetml.sheet`, which Excel refuses to open. Map the common types
// instead; anything unknown falls back to a neutral .bin.
const MIME_EXTENSIONS: Record<string, string> = {
  // Office documents
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.ms-powerpoint': 'ppt',
  // Documents / data
  'application/pdf': 'pdf',
  'application/zip': 'zip',
  'application/gzip': 'gz',
  'application/x-tar': 'tar',
  'application/json': 'json',
  'application/xml': 'xml',
  'application/javascript': 'js',
  'application/yaml': 'yaml',
  'text/plain': 'txt',
  'text/html': 'html',
  'text/css': 'css',
  'text/csv': 'csv',
  'text/markdown': 'md',
  'text/xml': 'xml',
  // Images
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'image/bmp': 'bmp',
  'image/avif': 'avif',
  'image/x-icon': 'ico',
  // Media
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
  'audio/ogg': 'ogg',
  'video/mp4': 'mp4',
  'video/webm': 'webm'
}

export function extensionFor(mime: string | null | undefined): string {
  const base = (mime ?? '').split(';')[0].trim().toLowerCase()
  return MIME_EXTENSIONS[base] ?? 'bin'
}

// Scan the first `limit` bytes for an ASCII substring (ZIP local file
// headers store entry names as plain bytes right after the fixed header).
function asciiIncludes(bytes: Uint8Array, needle: string, limit = 4096): boolean {
  const n = needle.length
  const end = Math.min(bytes.length, limit)
  outer: for (let i = 0; i + n <= end; i++) {
    for (let j = 0; j < n; j++) {
      if (bytes[i + j] !== needle.charCodeAt(j)) continue outer
    }
    return true
  }
  return false
}

// Magic-byte sniffing for responses whose Content-Type is missing, opaque
// (application/octet-stream), or mislabeled (e.g. "json" for an Excel
// export), so a saved file still gets an openable extension. The ZIP
// branch disambiguates Office Open XML packages: OPC archives list
// [Content_Types].xml as the first entry, and the app folder that follows
// (xl/ | word/ | ppt/) identifies the product. Plain ZIPs and other
// ZIP-family members (jar, apk) report as zip; the OLE compound container
// reports as xls — the most common API-export payload in that container
// (Excel 97-2003).
export function sniffExtension(bytes: Uint8Array): string | null {
  if (bytes.length < 4) return null
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07)) {
    if (asciiIncludes(bytes, '[Content_Types].xml')) {
      if (asciiIncludes(bytes, 'word/')) return 'docx'
      if (asciiIncludes(bytes, 'ppt/')) return 'pptx'
      if (asciiIncludes(bytes, 'xl/')) return 'xlsx'
      return 'zip'
    }
    return 'zip'
  }
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0 &&
      bytes[4] === 0xa1 && bytes[5] === 0xb1 && bytes[6] === 0x1a && bytes[7] === 0xe1) return 'xls'
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) return 'pdf' // %PDF
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png'
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg'
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) return 'gif' // GIF8
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
      bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'webp' // RIFF…WEBP
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) return 'gz'
  return null
}

// Blob convenience wrapper: reads the first 4 KB (enough for the ZIP
// entry-name scan) and sniffs the extension.
export async function sniffBlobExtension(blob: Blob): Promise<string | null> {
  const head = new Uint8Array(await blob.slice(0, 4096).arrayBuffer())
  return sniffExtension(head)
}

// Extract a download filename from a Content-Disposition header value.
// Handles `filename="a.xlsx"`, bare `filename=a.xlsx` and the RFC 5987
// extended form `filename*=UTF-8''%E6%8A%A5%E8%A1%A8.xlsx`. Returns null
// when no usable filename is present.
export function filenameFromContentDisposition(value: string | null | undefined): string | null {
  if (!value) return null

  const sanitize = (name: string): string | null => {
    // Strip path separators / control chars so a hostile header can't
    // escape the download directory.
    const clean = name.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').trim()
    return clean || null
  }

  // Extended form first — it is the authoritative UTF-8 name when present.
  const ext = /filename\*\s*=\s*([^;]+)/i.exec(value)
  if (ext) {
    const m = /^([\w!#$%&+^_`{}~-]+)'([^']*)'(.*)$/.exec(ext[1].trim())
    if (m) {
      try {
        const decoded = decodeURIComponent(m[3])
        const clean = sanitize(decoded)
        if (clean) return clean
      } catch {
        // Malformed percent-encoding — fall through to the plain form.
      }
    }
  }

  const plain = /filename\s*=\s*("((?:[^"\\]|\\.)*)"|([^;]*))/i.exec(value)
  if (plain) {
    const raw = plain[2] !== undefined ? plain[2].replace(/\\(.)/g, '$1') : (plain[3] ?? '')
    const clean = sanitize(raw.trim())
    if (clean) return clean
  }
  return null
}