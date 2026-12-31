**English** | [简体中文](./README.zh-CN.md)

# Pico API

A lightweight HTTP client and REST API testing tool for Chrome. Send requests,
debug APIs, and watch streaming responses live — without leaving your browser
or creating an account.

[![Chrome Web Store](https://img.shields.io/badge/Chrome%20Web%20Store-Install-34A853)](https://chromewebstore.google.com/detail/nckjedkhineddehjkdlgaibfgpacmhcl)

![Pico API screenshot: streaming response with live chunks](docs/assets/hero-1280x800.png)

> `pico-` is the SI prefix for 10⁻¹² — the smallest meaningful unit.
> We aim to be the smallest REST client that still feels useful.

## Why Pico API

- **Zero setup** — runs inside Chrome as a tab, no account, no workspace, no cloud sync
- **Local-first & private** — everything stays in your browser's IndexedDB; no analytics, no ads, no third-party scripts ([privacy policy](https://fengliii123.github.io/pico-api/privacy.html))
- **Small on purpose** — the request/response workflow you actually use daily, without the platform weight

## Features

- HTTP request builder: method, URL, params, headers, auth (Bearer / Basic / API key), body (urlencoded / raw JSON / XML / text / form-data) with a CodeMirror raw editor — JSON key completion, validity pills, theme-aware syntax colors
- **Live streaming responses** — SSE and chunked responses render chunk by chunk as they arrive, with an event-level live view (event / id / data cards) for `text/event-stream`
- **GraphQL body mode** — query / variables editors; sent as the `{ query, variables }` JSON envelope, with Postman round-trip
- **Binary body mode** — send a single file as raw bytes
- **OAuth 2.0 (client credentials)** — token fetched automatically before each send, cached in memory only, injected as Bearer
- **Dynamic variables** — `{{$timestamp}}`, `{{$guid}}`, `{{$randomInt}}`, `{{$randomFullName}}` and more resolve at send time anywhere
- **Precise error diagnostics** — failed requests surface the real browser-level network error code (e.g. `net::ERR_CONNECTION_REFUSED`) with a plain-language cause, not a bare "Failed to fetch"
- **True session replay** — cURL imported from DevTools replays with real headers: Cookie, Referer, and User-Agent are sent as-is (via declarativeNetRequest), so authenticated endpoints behave like the browser
- Response viewer with Content-Type-aware rendering (JSON tree, formatted body, headers, cookies, timing)
- Environments & global variables with `{{variable}}` substitution across URL, headers, body, and scripts
- Pre-request & post-response scripts with a Postman-style `pm` API (sandboxed iframe), including `pm.test` assertions, `pm.sendRequest` (fetch another endpoint from a script), and `pm.collectionVariables` (aliased to globals — there is no collection-scope store; `pm.setNextRequest` is not supported without a collection runner)
- Collections: tree-structured folders (up to 5 levels), duplicate, move
- Request tabs: open several requests at once, switch/close them like browser tabs; saved-request tabs survive a reload
- History of sent requests (capped) with resend, plus a two-entry diff view of recorded response bodies
- Collection runner (minimal): right-click a folder → run its requests in order with a delay and a pass/fail summary
- Import cURL commands, Postman Collection v2.1 backups (format auto-detected), Insomnia v4 exports, HAR captures, OpenAPI/Swagger specs, and Apifox projects; export collections back to Postman v2.1 or OpenAPI; copy any request as cURL
- Browser cookie forwarding + CORS bypass via the extension service worker
- Command palette (⌘K) and keyboard shortcuts for send / save / switch request / switch environment
- English & 简体中文 UI

## Install

**From the Chrome Web Store** (recommended):

[Install Pico API for Chrome](https://chromewebstore.google.com/detail/nckjedkhineddehjkdlgaibfgpacmhcl) — search for "Pico API" in the [Chrome Web Store](https://chromewebstore.google.com) if you prefer.

**From source**:

1. `npm run build`
2. Open `chrome://extensions/`
3. Enable "Developer mode"
4. "Load unpacked" → select `dist/`

## Brand

- **Name**: Pico API (short: **Pico**)
- **Pronunciation**: "PEE-co" (rhymes with "echo", not "pick-o")
- **Tagline**: "Smallest meaningful unit of a REST client"
- **Palette anchor**: deep teal (`#088066`) — deepened for AA contrast with white text; the paper-plane logo echoes the Send button.

## Tech stack

- Vue 3 + TypeScript + Vite
- Pinia for state
- Ant Design Vue for UI components
- Native IndexedDB for persistence
- **No `vuedraggable`** — KeyValueTable uses native HTML5 drag-and-drop
  (the vuedraggable ecosystem is stuck on Vue 2 / Sortable.js shims).

## Development

```bash
npm install
npm run dev      # local dev (loads into a normal browser tab)
npm run build    # production build into dist/
npm test         # unit tests (vitest)
```

After `npm run dev`, open one of these URLs in your browser. The project
root has no `index.html` — visiting `http://localhost:5173/` returns 404,
you have to navigate to a specific entry:

- Main UI:     <http://localhost:5173/src/options/index.html>
- Sandbox:     <http://localhost:5173/src/sandbox/index.html>

## Layout

```
src/
├── background/      service worker (request bridge, streaming, cookie injection)
├── options/         main UI (Vue app)
├── sandbox/         script sandbox (iframe running user scripts)
├── components/
│   ├── layout/      AppLayout
│   ├── tree/        CollectionTree + treeUtils
│   ├── request/     RequestEditor + KeyValueTable + BodyEditor + MethodDropdown
│   ├── response/    ResponsePanel + ResponseBodyRenderer
│   └── common/      StatusTag, EmptyState, CommandPalette, HistoryPanel, SettingsModal…
├── stores/          Pinia: collection, request, response, settings, environment
├── db/              IndexedDB schema + CRUD
├── core/            pure functions: http, headers, url, body, curl, openapi, scripts…
└── utils/           id, format
```

## License

Released under the [MIT License](./LICENSE). You are free to use, modify,
and redistribute the code. The compiled extension is also available on the
Chrome Web Store.
