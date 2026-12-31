// Local endpoint fixture for the Playwright e2e smoke test.
// Deterministic, offline-safe targets: JSON GET (with a custom response
// header), POST echo, and an SSE stream. CORS is fully open (including
// exposed headers) because the dev/preview build sends via plain fetch.
const http = require('http')

const PORT = 8896

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x')
  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Expose-Headers': '*'
  }
  if (req.method === 'OPTIONS') {
    res.writeHead(204, cors)
    return res.end()
  }

  if (url.pathname === '/users/1' && req.method === 'GET') {
    res.writeHead(200, { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'X-Trace-Id': 'e2e-123' })
    return res.end(JSON.stringify({ id: 1, name: 'Leanne Graham', tags: ['a', 'b'], profile: { active: true, score: 9.5 } }))
  }

  if (url.pathname === '/echo' && req.method === 'POST') {
    let body = ''
    req.on('data', c => { body += c })
    req.on('end', () => {
      res.writeHead(200, { ...cors, 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ method: req.method, contentType: req.headers['content-type'] || '', received: body }))
    })
    return
  }

  if (url.pathname === '/sse') {
    res.writeHead(200, { ...cors, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' })
    let n = 0
    const timer = setInterval(() => {
      n += 1
      res.write(`event: delta\nid: ${n}\ndata: ${JSON.stringify({ seq: n })}\n\n`)
      if (n >= 10) { clearInterval(timer); res.end() }
    }, 200)
    req.on('close', () => clearInterval(timer))
    return
  }

  // Any-method echo: returns everything the server received, so tests can
  // assert on outgoing headers/body exactly as they hit the wire.
  if (url.pathname === '/echo-headers') {
    let body = ''
    req.on('data', c => { body += c })
    req.on('end', () => {
      res.writeHead(200, { ...cors, 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({
        method: req.method,
        path: url.pathname,
        query: Object.fromEntries(url.searchParams),
        headers: req.headers,
        body
      }))
    })
    return
  }

  // OAuth 2.0 token endpoint: validates the client-credentials shape
  // (Basic auth client42:s3cret + grant_type=client_credentials) and issues
  // a fixed token, so the auth pipeline can be tested end to end.
  if (url.pathname === '/oauth/token' && req.method === 'POST') {
    let body = ''
    req.on('data', c => { body += c })
    req.on('end', () => {
      const expected = 'Basic ' + Buffer.from('client42:s3cret').toString('base64')
      const ok = req.headers.authorization === expected && body.includes('grant_type=client_credentials')
      if (!ok) {
        res.writeHead(400, { ...cors, 'Content-Type': 'application/json; charset=utf-8' })
        res.end(JSON.stringify({ error: 'invalid_client', error_description: 'bad credentials or grant_type' }))
        return
      }
      res.writeHead(200, { ...cors, 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ access_token: 'cc-token-e2e-123', token_type: 'Bearer', expires_in: 3600 }))
    })
    return
  }

  // Binary zip: starts with the PK magic and contains invalid-UTF8 bytes so
  // binary detection (U+FFFD/control-char sniffing) has something to bite on.
  if (url.pathname === '/binary/zip') {
    const bytes = Buffer.alloc(300)
    for (let i = 0; i < bytes.length; i++) bytes[i] = i % 256
    bytes[0] = 0x50; bytes[1] = 0x4b; bytes[2] = 0x03; bytes[3] = 0x04
    bytes[10] = 0xff; bytes[11] = 0xfe; bytes[12] = 0x00; bytes[13] = 0xd8
    res.writeHead(200, {
      ...cors,
      'Content-Type': 'application/zip',
      'Content-Length': bytes.length,
      'Content-Disposition': 'attachment; filename="promo.zip"'
    })
    return res.end(bytes)
  }

  if (url.pathname === '/binary/pdf') {
    const pdf = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\ntrailer\n%%EOF\n')
    res.writeHead(200, {
      ...cors,
      'Content-Type': 'application/pdf',
      'Content-Length': pdf.length,
      'Content-Disposition': 'inline; filename="report.pdf"'
    })
    return res.end(pdf)
  }

  if (url.pathname === '/redirect') {
    res.writeHead(302, { ...cors, Location: '/users/1' })
    return res.end()
  }

  // Delayed 200 — ms via query (?ms=1500) for timeout/cancel cases.
  if (url.pathname === '/delay') {
    const ms = Math.min(Number(url.searchParams.get('ms') || 1000), 30_000)
    setTimeout(() => {
      res.writeHead(200, { ...cors, 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ waited: ms }))
    }, ms)
    req.on('close', () => { /* client gone */ })
    return
  }

  if (url.pathname === '/status/500') {
    res.writeHead(500, { ...cors, 'Content-Type': 'application/json; charset=utf-8' })
    return res.end(JSON.stringify({ code: 500, message: 'boom from fixture' }))
  }

  res.writeHead(404, { ...cors, 'Content-Type': 'application/json' })
  res.end(JSON.stringify({ error: 'not found', path: url.pathname }))
})

server.listen(PORT, '127.0.0.1', () => console.log(`e2e fixture server on http://127.0.0.1:${PORT}`))
