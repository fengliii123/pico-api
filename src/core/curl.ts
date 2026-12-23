// cURL import/export.
//
// toCurl: render a NormalizedRequest as a runnable `curl …` command.
// We use a small hand-rolled quote function (rather than shell-quote's)
// because shell-quote escapes ':' anywhere it appears, which breaks URLs
// when pasted back into bash.
//
// fromCurl: parse a pasted curl command back into a DraftRequest. Supports
// the most common flags (-X, -H/-header, -d/--data/--data-raw/--data-binary,
// --data-urlencode, -b/--cookie, -L, --compressed, -k, -u) plus the bare
// URL positional argument.
//
// Limitations:
//   - form-data file fields can't be exported (we'd need a file path the
//     shell can read; we only have an in-memory File object). We emit a
//     comment listing the field names instead.
//   - --data-urlencode is parsed but doesn't re-encode on export (we
//     serialize as --data-raw with the joined kv string).

import { parse as shellParse } from 'shell-quote'
import type { DraftRequest, KeyValueRow, RequestBody, HttpMethod, FormDataRow, SavedRequest, EnvironmentVariable } from './types'
import { bytesToBase64 } from './binaryTransport'
import { defaultRequestSettings } from './defaults'
import { normalize } from './http'
import { extractParamsFromUrl } from './url'
import { migrateScripts } from './scripts/migrate'

// POSIX-safe single-quote. Wraps the token in '…' and rewrites any
// internal ' as '\'' (close-quote, escaped quote, reopen-quote). This is
// the same recipe shell-quote uses, minus its overzealous ':' handling.
function shellQuote(tokens: string[]): string {
  return tokens.map(t => {
    if (t === '') return "''"
    // Characters that warrant quoting. We deliberately exclude ':' so
    // URLs like https://example.com remain readable.
    if (!/[\s"'\\$`#&|;<>(){}*?\[\]!~]/.test(t)) return t
    return "'" + t.replace(/'/g, "'\\''") + "'"
  }).join(' ')
}


export function toCurl(
  req: DraftRequest & { url: string },
  opts: { url?: string; method: string; headers: Record<string, string>; body?: BodyInit | null }
): string {
  const lines: string[] = []
  // Prefer the normalized URL ({{vars}} resolved, params joined) so the
  // exported command is runnable as-is; fall back to the raw draft URL.
  lines.push(`curl ${shellQuote([opts.url ?? req.url])}`)

  if (opts.method && opts.method !== 'GET') {
    lines.push(`  -X ${opts.method}`)
  }

  for (const [k, v] of Object.entries(opts.headers)) {
    // curl's no-value syntax: `-H 'Name;'` sends an empty-value header,
    // while `-H 'Name:'` would REMOVE it — so empty values must use ';'.
    lines.push(`  -H ${shellQuote([v ? `${k}: ${v}` : `${k};`])}`)
  }

  // Body — we can only meaningfully export raw / urlencoded; form-data
  // with files needs a file path the shell can read, which we don't have.
  if (req.body) {
    const b = req.body
    if (b.mode === 'raw' && typeof b.rawText === 'string' && b.rawText) {
      lines.push(`  --data-raw ${shellQuote([b.rawText])}`)
    } else if (b.mode === 'urlencoded' && b.urlencoded) {
      const kv = b.urlencoded
        .filter(r => r.enabled && r.key)
        .map(r => `${encodeURIComponent(r.key)}=${encodeURIComponent(r.value)}`)
        .join('&')
      if (kv) lines.push(`  --data-raw ${shellQuote([kv])}`)
    } else if (b.mode === 'formdata' && b.formdata) {
      const files = b.formdata.filter(r => r.enabled && r.kind === 'file' && r.key)
      const texts = b.formdata.filter(r => r.enabled && r.kind === 'text' && r.key)
      for (const t of texts) {
        lines.push(`  -F ${shellQuote([`${t.key}=${t.value ?? ''}`])}`)
      }
      for (const f of files) {
        // We don't have the original file path; emit a placeholder that
        // signals the user needs to fill in @/path/to/file.
        lines.push(`  -F ${shellQuote([`${f.key}=@/path/to/${f.fileName || 'file'}`])}`)
      }
    }
  }

  return lines.join(' \\\n')
}

// Convenience: normalize a draft (resolving {{vars}}) and render it as curl.
// Several UI call sites need "the curl for this request" and were each
// repeating the same normalize → toCurl dance.
export function draftToCurl(
  draft: DraftRequest,
  env: EnvironmentVariable[] = [],
  globals: EnvironmentVariable[] = []
): string {
  return toCurl(draft, normalize(draft, env, globals))
}

// SavedRequest → the draft shape (they share all the fields that matter
// for serialization), for the renderers below.
function savedToDraft(saved: SavedRequest): DraftRequest {
  return {
    id: saved.id,
    folderId: saved.folderId,
    name: saved.name,
    method: saved.method,
    url: saved.url,
    headers: saved.headers,
    params: saved.params,
    body: saved.body,
    auth: saved.auth ?? { type: 'none' },
    scripts: migrateScripts(saved.scripts),
    settings: saved.settings ?? defaultRequestSettings()
  }
}

export function savedToCurl(
  saved: SavedRequest,
  env: EnvironmentVariable[] = [],
  globals: EnvironmentVariable[] = []
): string {
  return draftToCurl(savedToDraft(saved), env, globals)
}

// Render a normalized request as a runnable JS fetch snippet. Mirrors
// toCurl's inputs so call sites can swap the renderer in one line.
export function toFetch(
  req: DraftRequest & { url: string },
  opts: { url?: string; method: string; headers: Record<string, string>; body?: BodyInit | null }
): string {
  const lines: string[] = []
  lines.push(`const res = await fetch(${JSON.stringify(opts.url ?? req.url)}, {`)
  lines.push(`  method: ${JSON.stringify(opts.method)},`)
  const headerEntries = Object.entries(opts.headers)
  if (headerEntries.length > 0) {
    lines.push('  headers: {')
    for (const [k, v] of headerEntries) {
      lines.push(`    ${JSON.stringify(k)}: ${JSON.stringify(v)},`)
    }
    lines.push('  },')
  }

  // Same body coverage as toCurl: raw / urlencoded serialize to a string;
  // form-data with files can't be expressed without the File objects.
  let bodyLiteral: string | undefined
  if (req.body) {
    const b = req.body
    if (b.mode === 'raw' && typeof b.rawText === 'string' && b.rawText) {
      bodyLiteral = b.rawText
    } else if (b.mode === 'urlencoded' && b.urlencoded) {
      bodyLiteral = b.urlencoded
        .filter(r => r.enabled && r.key)
        .map(r => `${encodeURIComponent(r.key)}=${encodeURIComponent(r.value)}`)
        .join('&') || undefined
    }
  }
  if (bodyLiteral !== undefined) {
    lines.push(`  body: ${JSON.stringify(bodyLiteral)},`)
  }
  lines.push('});')
  lines.push('console.log(res.status, await res.text());')
  return lines.join('\n')
}

export function savedToFetch(
  saved: SavedRequest,
  env: EnvironmentVariable[] = [],
  globals: EnvironmentVariable[] = []
): string {
  const draft = savedToDraft(saved)
  return toFetch(draft, normalize(draft, env, globals))
}


export interface CurlImportResult {
  request: DraftRequest
  warnings: string[]
}

// Windows CMD "Copy as cURL" escapes metacharacters with ^ (e.g. ^" for
// quotes) and uses a trailing ^ as the line continuation. Gate on the
// telltale ^" so genuine ^ characters in POSIX commands are untouched.
// The carets are KEPT here — tokenizeWindowsCmd consumes them, because
// blindly stripping first loses the quotes inside a JSON body (see below).
function preprocessWindowsCmd(cmd: string): string {
  if (!cmd.includes('^"')) return cmd
  return cmd.replace(/\^\r?\n\s*/g, ' ')
}

// Tokenize a Windows CMD command line. CMD cannot be fed to the POSIX
// shell-quote parser: after stripping carets, `--data-raw "^"{^"a^":1^}"^"`
// becomes `"{"a":1}"` whose inner quotes shell-quote reads as delimiters
// and the JSON body collapses to `{a:1}` (real quotes lost). Walk the
// characters directly instead.
//
// Two inner-quote styles exist in the wild and must both survive:
//   - DevTools CMD:       --data-raw ^"{^"name^":^"abc^"}^"   (inner ^" literal)
//   - backslash variants: --data-raw ^"^{^\^"a^\^":1^}^"      (inner ^\" literal)
// Rules: out-of-quotes `^"` OPENS the argument (dropped). An in-quotes `^"`
// is the closing delimiter only when nothing but space/end follows it
// (dropped); otherwise it is a literal quote emitted into the value. This
// lookahead keeps JSON bodies byte-exact (`{"name":"abc"}` survives) while
// `^"Content-Type: application/json^"` still splits on the arg boundary.
function tokenizeWindowsCmd(cmd: string): string[] {
  const tokens: string[] = []
  let cur = ''
  let inQuotes = false
  const push = () => { if (cur) tokens.push(cur); cur = '' }
  for (let i = 0; i < cmd.length; i++) {
    const ch = cmd[i]
    if (ch === '^' && i + 1 < cmd.length) {
      const n1 = cmd[i + 1]
      if (n1 === '"') {
        const next = cmd[i + 2]
        if (inQuotes && next !== undefined && next !== ' ') {
          cur += '"' // inner literal quote, argument continues
        } else {
          inQuotes = !inQuotes // opener (out→in) or closer (in→out)
        }
        i++
        continue
      }
      if (n1 === '\\' && cmd[i + 2] === '^' && cmd[i + 3] === '"') {
        // ^\^" — backslash-style inner literal quote (4 chars).
        if (inQuotes) cur += '"'
        i += 3
        continue
      }
      if (n1 === '\\' && cmd[i + 2] === '"') {
        // ^\" — 3-char variant of the same literal.
        if (inQuotes) cur += '"'
        i += 2
        continue
      }
      cur += n1
      i++
      continue
    }
    if (ch === ' ' && !inQuotes) { push(); continue }
    cur += ch
  }
  push()
  return tokens
}

// PowerShell "Copy as cURL" uses a trailing backtick as the line
// continuation and escapes " and $ as `" / `$ inside double-quoted
// strings. Gate on backtick-newline so genuine backticks in POSIX
// commands are untouched. Escapes map to their POSIX equivalents
// (\" and \$) so shell-quote reads them as literals.
function preprocessPowerShell(cmd: string): string {
  if (!/`\r?\n/.test(cmd)) return cmd
  return cmd
    .replace(/`\r?\n\s*/g, '')
    .replace(/`(["$])/g, '\\$1')
}

export function fromCurl(cmd: string): CurlImportResult {
  const warnings: string[] = []
  const psJoined = preprocessPowerShell(cmd)
  const isCmd = psJoined.includes('^"')
  const cleaned = preprocessWindowsCmd(psJoined).replace(/\\\n\s*/g, ' ').trim()
  if (!cleaned) {
    throw new Error('Empty command')
  }

  // POSIX commands go through shell-quote, which parses them the way a
  // POSIX shell would (mixed strings + {op} tokens). CMD commands use the
  // dedicated tokenizer above — see its comment for why shell-quote can't.
  const tokens = (
    isCmd ? tokenizeWindowsCmd(cleaned) : shellParse(cleaned)
  ) as Array<string | { op?: string; pattern?: string }>

  let method: HttpMethod = 'GET'
  let url = ''
  const headers: KeyValueRow[] = []
  let rawBody = ''
  let hasBody = false
  const formRows: FormDataRow[] = []

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    // Operator tokens (like '|', ';', '&') appear when the user pastes
    // a pipeline. We only care about the leading curl command — bail at
    // the first pipe / separator.
    if (typeof t !== 'string') {
      if (t.op === '|' || t.op === ';' || t.op === '&&' || t.op === '||') break
      continue
    }

    // The first positional argument that isn't a flag is the URL.
    if (t === 'curl') continue
    if (!t.startsWith('-')) {
      if (!url) url = t
      continue
    }

    // Flag handling. Some flags take a value as a separate token, others
    // are boolean.
    const flag = t
    const next = (): string | undefined => {
      const nx = tokens[i + 1]
      if (typeof nx === 'string') {
        i++
        return nx
      }
      return undefined
    }

    if (flag === '-X' || flag === '--request') {
      const v = next()
      if (v) method = normalizeMethod(v)
    } else if (flag === '-H' || flag === '--header') {
      const v = next()
      if (v) headers.push(parseHeader(v))
    } else if (
      flag === '-d' || flag === '--data' ||
      flag === '--data-raw' || flag === '--data-binary'
    ) {
      const v = next()
      if (v !== undefined) {
        // curl joins multiple -d values with '&' — overwriting here would
        // silently drop all but the last.
        rawBody = rawBody ? rawBody + '&' + v : v
        hasBody = true
        // -d implies POST when no -X given (curl's own behavior).
        if (method === 'GET') method = 'POST'
      }
    } else if (flag === '--data-urlencode') {
      const v = next()
      if (v !== undefined) {
        // We don't try to be smart about the encoding marker (the part
        // before '=' if present). Just stash the joined body and let the
        // user fix it in the editor if needed.
        rawBody = (rawBody ? rawBody + '&' : '') + v
        hasBody = true
        if (method === 'GET') method = 'POST'
      }
    } else if (flag === '-F' || flag === '--form') {
      const v = next()
      if (v !== undefined) {
        const eq = v.indexOf('=')
        if (eq > 0) {
          const key = v.slice(0, eq)
          const val = v.slice(eq + 1)
          if (val.startsWith('@')) {
            // File field — we can't read the sender's filesystem, keep the
            // filename so the user can re-attach in the editor.
            const path = val.slice(1).split(/[\\/]/).pop() || 'file'
            formRows.push({ key, kind: 'file', enabled: true, file: null, fileName: path })
          } else {
            // Strip curl's per-field modifiers (;type=…, ;filename=…).
            const text = val.split(';')[0]
            formRows.push({ key, kind: 'text', enabled: true, value: text })
          }
          hasBody = true
          if (method === 'GET') method = 'POST'
        }
      }
    } else if (flag === '-b' || flag === '--cookie') {
      const v = next()
      if (v) headers.push({ key: 'Cookie', value: v, enabled: true })
    } else if (flag === '-u' || flag === '--user') {
      const v = next()
      if (v) {
        // btoa() throws on non-Latin1 credentials (CJK passwords etc.) —
        // encode UTF-8 bytes first, which is also the correct wire format.
        const auth = 'Basic ' + bytesToBase64(new TextEncoder().encode(v))
        headers.push({ key: 'Authorization', value: auth, enabled: true })
      }
    } else if (flag === '-L' || flag === '--location' ||
               flag === '-k' || flag === '--insecure' ||
               flag === '--compressed' || flag === '-s' || flag === '--silent' ||
               flag === '-S' || flag === '--show-error' || flag === '-v' || flag === '--verbose') {
      // Boolean flags we ignore for the model — they don't affect the
      // outgoing request shape we care about.
    } else if (flag === '--url') {
      // Explicit --url flag (used by some tools instead of bare URL).
      const v = next()
      if (v && !url) url = v
    } else if (flag.startsWith('-')) {
      // Unknown flag — try to consume a value if the next token doesn't
      // look like a flag or a URL. Some users pass options like
      // --connect-timeout 5; others like --http1.1 directly precede the
      // URL, which must survive as the request target.
      const nx = tokens[i + 1]
      if (typeof nx === 'string' && !nx.startsWith('-') && !/^[a-z][a-z0-9+.-]*:\/\//i.test(nx)) i++
      warnings.push(`Ignored unsupported flag: ${flag}`)
    }
  }

  if (!url) {
    throw new Error('No URL found in cURL command')
  }

  // Build the body shape based on Content-Type + body presence.
  // -F wins when present: also drop the copied multipart Content-Type —
  // its boundary belongs to curl's own serialization, ours will differ.
  let body: RequestBody
  if (formRows.length > 0) {
    const filtered = headers.filter(
      h => h.key.toLowerCase() !== 'content-type' ||
           !h.value.toLowerCase().includes('multipart/form-data')
    )
    headers.length = 0
    headers.push(...filtered)
    body = { mode: 'formdata', formdata: formRows }
  } else {
    body = inferBody(headers, rawBody, hasBody)
  }

  // Pull path/query params out of the URL into the structured fields so
  // they're editable in the UI.
  const { url: cleanUrl, params } = extractParamsFromUrl(url)

  const request: DraftRequest = {
    id: null,
    folderId: null,
    name: deriveName(url, method),
    method,
    url: cleanUrl,
    headers,
    params,
    body,
    auth: { type: 'none' },
    scripts: { preRequest: '', postResponse: '' },
    settings: defaultRequestSettings()
  }
  return { request, warnings }
}

function normalizeMethod(m: string): HttpMethod {
  const u = m.trim().toUpperCase()
  // Accept any HTTP token (WebDAV's PROPFIND/REPORT, custom gateway
  // verbs, …). Only fall back to GET for clearly malformed values.
  return /^[A-Z][A-Z0-9-]*$/.test(u) ? u : 'GET'
}

function parseHeader(raw: string): KeyValueRow {
  // Header lines come as "Key: Value" — split on the first colon.
  const idx = raw.indexOf(':')
  if (idx < 0) {
    // curl's no-value header syntax: `-H 'Name;'` sends `Name` with an
    // empty value — the ';' is curl syntax, not part of the name (Chrome
    // DevTools "Copy as cURL" emits this form for empty-value headers).
    const key = raw.trim()
    return { key: key.endsWith(';') ? key.slice(0, -1).trim() : key, value: '', enabled: true }
  }
  let key = raw.slice(0, idx).trim()
  const value = raw.slice(idx + 1).trim()
  // Mangled exports sometimes append ': ' to the no-value form (`Name;: `),
  // leaving a name that isn't a valid token and would be dropped at send
  // time. With an empty value the intent is clearly curl's `Name;` —
  // normalize; with a real value keep the name untouched.
  if (!value && key.endsWith(';')) key = key.slice(0, -1).trim()
  return { key, value, enabled: true }
}

export function inferBody(headers: KeyValueRow[], rawBody: string, hasBody: boolean): RequestBody {
  if (!hasBody) return { mode: 'none' }

  const ct = headers.find(h => h.key.toLowerCase() === 'content-type')?.value ?? ''

  if (ct.includes('application/x-www-form-urlencoded') && rawBody) {
    // Decode k=v&k2=v2 into rows. A bare '%' (e.g. "50% off") makes
    // decodeURIComponent throw — fall back to the raw token so the import
    // still lands and the user can fix it in the editor.
    const safeDecode = (s: string) => {
      try { return decodeURIComponent(s) } catch { return s }
    }
    const urlencoded: KeyValueRow[] = rawBody.split('&').map(pair => {
      const eq = pair.indexOf('=')
      if (eq < 0) return { key: safeDecode(pair), value: '', enabled: true }
      return {
        key: safeDecode(pair.slice(0, eq)),
        value: safeDecode(pair.slice(eq + 1)),
        enabled: true
      }
    })
    return { mode: 'urlencoded', urlencoded }
  }

  // Default to raw text — best-effort guess of rawType by content.
  let rawType: 'json' | 'xml' | 'text' = 'text'
  let rawText = rawBody
  const trimmed = rawBody.trim()
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    rawType = 'json'
    // Copied curl bodies are usually minified — beautify on import so the
    // editor opens readable. Best-effort: unparseable bodies (e.g. unquoted
    // {{var}} placeholders) stay untouched for the user to fix.
    try {
      rawText = JSON.stringify(JSON.parse(trimmed), null, 2)
    } catch { /* keep original */ }
  } else if (trimmed.startsWith('<')) {
    rawType = 'xml'
  }
  return { mode: 'raw', rawType, rawText }
}

function deriveName(url: string, method: string): string {
  try {
    const u = new URL(url)
    const path = u.pathname.replace(/\/$/, '') || '/'
    const last = path.split('/').filter(Boolean).slice(-1)[0] || u.hostname
    return `${method} ${last}`.slice(0, 60)
  } catch {
    return 'Imported cURL'
  }
}
