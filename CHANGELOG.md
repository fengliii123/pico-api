# Changelog

All notable changes to Pico API are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.3.0] — 2026-12-31

### Added

- **GraphQL body mode** — dedicated query / variables editors; serialized
  as the `{ query, variables }` JSON envelope with auto `Content-Type`.
  Postman Collection import no longer drops GraphQL bodies (it used to
  import them as empty raw text), and GraphQL round-trips through Postman
  export/import; OpenAPI export documents them as JSON examples.
- **Binary body mode** — send a single file as raw bytes, with
  Content-Type defaulting to the file's MIME type (fallback
  `application/octet-stream`). Postman file-mode round-trip supported.
- **OAuth 2.0 (client credentials)** — the access token is fetched
  automatically before each send and injected as `Authorization: Bearer`.
  Tokens are cached in memory until just before expiry and never
  persisted. Includes a "Get Token" live probe in the auth editor, env
  variable interpolation in every field, and Postman round-trip.
- **Field-level dynamic variables** — `{{$timestamp}}`, `{{$guid}}`,
  `{{$randomUUID}}`, `{{$randomInt}}`, `{{$isoTimestamp}}`,
  `{{$timestampMs}}`, `{{$randomFirstName}}`, `{{$randomLastName}}`,
  `{{$randomFullName}}`, `{{$randomEmail}}`, `{{$randomBoolean}}`,
  `{{$randomCity}}`, `{{$randomCountry}}` resolve at send time anywhere
  (URL, params, headers, body). The same resolver now backs
  `pm.variables.replaceIn` in scripts; dynamic names cannot be shadowed
  by user variables.
- **SSE event-level live view** — streaming `text/event-stream`
  responses now render as named event cards (event / id / data) while
  the stream is in flight, with a toggle back to the raw view.
- **Collection runner (minimal)** — right-click a folder → Run folder:
  ordered sends with per-request toggles and an inter-request delay,
  live status/latency per row and a pass/fail summary. Runner sends go
  through the regular pipeline (variables, auth incl. OAuth 2.0, global
  defaults) and are recorded in history. Pre/post scripts are not
  executed by the runner yet.
- **History diff** — select exactly two history entries → Compare: a
  unified line diff of the recorded response bodies (16 KB preview kept
  per entry; huge bodies are head/tail-capped before diffing).
- **Insomnia import** — v4 exports parse through the same import dialog
  (auto-detected by shape): workspace/folder tree, bodies by mime type,
  and auth incl. OAuth 2.0 client credentials.
- **HAR import** — captured traffic becomes replayable requests, grouped
  under their URL host, with query strings and post data mapped to the
  matching body modes.
- **Cookie viewer** — a read-only view of the browser cookie jar in
  Settings (domain-grouped, filterable), for transparency into what
  cookie forwarding may send.
- **Global default timeout / response cap** — a per-request timeout or
  size of 0 now inherits the global default (Settings → Behavior).

### Fixed

- The live streaming view only updated after the stream finished; chunks
  now render as they arrive.
- Hardcoded English UI strings localized (toolbar tooltips, command
  palette group titles, the request-templates modal, the tree confirm
  button), and one reverse leak of Chinese into the English UI (OpenAPI
  duplicate-export warning) now follows the interface language.
- ~19 dead i18n keys removed; terminology unified (创建副本 vs 复制,
  未归档 vs 未分组, 接收中 vs 请求中); Chinese punctuation/ellipsis
  normalized; README/landing-page brand color corrected to #088066.

## [2.2.0] — 2026-12-28

### Added

- **Postman Collection v2.1 export & import** — the lossless backup format
  for your request tree: full nested folders, multiple saved copies of the
  same endpoint (impossible in OpenAPI), request order, auth, headers,
  and all body modes. The import tab auto-detects Postman vs OpenAPI
  files, so you can paste either without picking a format. Postman-format
  files from other tools import too.

### Fixed

- Export → import round-trip now preserves the request order.
- OpenAPI export/import keeps nested folder trees (folder paths encoded
  as `'/'`-separated tags, Postman/Insomnia-compatible) and folder-scope
  exports include descendant sub-folders.
- OpenAPI import: duplicate detection is scoped to the destination
  folder (restoring into a fresh folder imports everything), existing
  same-named folders are reused instead of duplicated, and folders whose
  requests were all duplicates are no longer dropped from the tree.
- Brand-new paper-plane identity across icons, promo tiles, and landing
  page; regenerated store screenshots.
- The request-tree context menu stays inside the viewport near the
  screen bottom, deep-nested rows keep long names inside the sidebar,
  and restoring from history no longer falsely flags requests as
  unsaved.

## [2.1.0] — 2026-12-25

### Added

- **Browser-level network error codes in error results**: when a request
  fails, the UI now shows the real cause (net::ERR_CONNECTION_REFUSED,
  net::ERR_NAME_NOT_RESOLVED, …) observed via webRequest, next to a
  plain-language explanation — no more guessing from a bare
  "Failed to fetch".
- Localized error messages: the classified failure reasons render in the
  interface language (English / 简体中文).
- Context menu near the bottom of the tree now flips up instead of
  running off-screen (both request and folder menus).
- Promotional screenshots and the landing-page hero regenerated from the
  current UI, including a new precise-error-diagnostics shot.

### Fixed

- Opening a request with a body no longer flags it as unsaved: the
  CodeMirror document replacement on load echoed back through the update
  listener as a phantom edit (GET was unaffected; every raw-body request
  showed the unsaved dot on open and on tab switches).
- Restoring a request from history no longer flags it as unsaved —
  restoring is opening, not editing; the dot appears on the first real
  edit while keeping the restored content across tab switches.

## [2.0.0] — 2026-12-23

### Fixed

- **Restricted headers now actually reach the wire.** 1.1.6 kept
  Cookie/Referer/User-Agent in the model, but Chrome's network stack
  silently strips them from service-worker `fetch()` calls regardless —
  replayed cURL requests went out with no session cookie (opaque 500s
  behind auth gateways). The service worker now registers a
  `declarativeNetRequest` session rule scoped to the exact request URL for
  the duration of each fetch, injecting Cookie / Referer / User-Agent at
  the network layer; rules are removed when the request settles and
  leftover rules are cleared on service-worker start. Verified end-to-end:
  all 14 headers of a real gateway cURL arrive byte-exact.
  *(new permission: `declarativeNetRequest`)*

- Windows CMD cURL import destroyed quotes inside JSON bodies
  (`{"name":"abc"}` collapsed to `{name:abc}`) because caret-stripping
  ran before shell parsing. Import now tokenizes CMD commands directly,
  preserving DevTools-style `^"` literals and backslash-style `^\^"`
  literals alike.

- `pm.response.code` was missing from the scripting API — migrated
  Postman scripts failed with `expected undefined`. It is now an alias of
  the response status, alongside the existing `pm.response.status`.

### Added

- 36 browser-level e2e cases (cURL import/export round-trips, header &
  body pipeline asserted on what the server receives, env vars, scripts,
  SSE streaming, binary download magic-byte checks, redirects, timeout,
  cancel, history, settings, theming, command palette), plus dedicated
  unit coverage for the CMD tokenizer and DNR rule builder.

### Changed

- **Bundle: antd vendor chunk cut 55%** (1.24 MB → 568 KB; gzip
  373 KB → 168 KB) by registering only the 22 component families the UI
  uses instead of the whole `ant-design-vue` default export.
- **Accessibility pass across the interface**: brand teal darkened
  (#00C9A7 → #088066) and tertiary text darkened so every text pair
  passes WCAG AA 4.5:1 — solid buttons, tab labels, method tags, hints.
  HTTP-method tag colors moved to theme-scoped CSS variables (dark and
  eye-care themes keep bright variants), tree method tags bumped to
  11px, row-enable checkboxes announce themselves to screen readers,
  and the sidebar logo renders from the 128px asset.

## [1.1.6] — 2026-12-14

### Fixed

- Cookies and other browser-restricted headers imported from cURL
  (Cookie, User-Agent, Referer, Origin…) are no longer stripped. The
  extension's service-worker fetch is privileged and can set them, so
  they now stay as normal editable header rows, go out on the wire, and
  are included in copy-as-curl. (The plain-web dev build still drops
  them, since a page fetch cannot set restricted headers.)

- curl import now understands the no-value header syntax `-H 'Name;'`
  (emitted by Chrome DevTools "Copy as cURL" for empty-value headers):
  it imports as `Name` with an empty value instead of a name containing
  a stray `;`. Copy-as-curl mirrors this — empty-value headers are
  exported as `Name;`, because the `Name: ` form makes real curl
  *remove* the header, breaking the round trip.

## [1.1.5] — 2026-12-14

### Fixed

- Invalid header names no longer kill the request with an opaque
  `fetch: Invalid name` error. A name that isn't a valid HTTP token
  (e.g. a stray `;` left by a mangled "copy as cURL" export) is now
  dropped at send time and surfaced as a virtual row explaining why.

### Changed

- curl import beautifies JSON request bodies by default (2-space
  indent), matching the editor's format action; unparseable bodies
  (e.g. unquoted `{{var}}` placeholders) are kept as-is.

## [1.1.4] — 2026-12-07

### Fixed

- PDF responses: the download button sat below the preview iframe,
  pushed out of sight by the tab content scroll — it now lives in a
  toolbar above the preview, always visible without scrolling. The
  "PDF preview" placeholder text only renders when the embedded
  preview can't.

## [1.1.3] — 2026-12-04

### Fixed

- **Binary responses (Excel/ZIP/PDF exports) download correctly now.**
  The streaming transport decoded every byte chunk as UTF-8 text, so
  binary payloads arrived corrupted (invalid sequences collapsed to
  U+FFFD) and saved files would not open. Chunks now travel
  base64-encoded over the bridge and the Blob is rebuilt from the raw
  bytes, on both the direct and extension paths.
- Download filenames are resolved properly instead of reusing the MIME
  subtype: Content-Disposition wins (including the RFC 5987 UTF-8
  form), then a MIME→extension map (an xlsx export no longer saves as
  `response-<ts>.vnd.openxmlformats-…sheet`), then magic-byte sniffing
  — Office Open XML packages are recognized down to the product
  (`xl/` → .xlsx, `word/` → .docx, `ppt/` → .pptx), plus zip / xls /
  pdf / png / jpg / gif / webp / gz signatures.
- Responses mislabeled with a text Content-Type but carrying binary
  bytes (U+FFFD or control characters after decoding) are classified
  as binary: the panel shows a file card (name + size + download
  button) instead of mojibake, and the live streaming view shows a
  "receiving binary data" hint while the bytes arrive.
- The blob object URL is revoked 30s after the download click instead
  of synchronously, so saving larger files can't be cut short.

## [1.1.2] — 2026-11-25

### Added

- **Copy as fetch.** The tree context menu can now generate a runnable
  JS `fetch` snippet (resolved URL, method, headers, body) alongside
  "Copy as cURL".
- PowerShell-flavored "Copy as cURL" imports: backtick line
  continuations and `` `" `` / `` `$ `` escapes are understood.
- curl `-F` imports land as form-data rows (file fields keep their
  filename); multiple `-d` values are joined with `&` as curl does.
- Custom HTTP methods (PROPFIND, REPORT, gateway verbs…) survive a
  cURL import instead of being degraded to GET.

### Fixed

- Long non-streaming requests no longer die silently when the MV3
  service worker is idled out mid-fetch (20s keep-alive heartbeat).
- Failed requests are recorded in history with status 0, so flaky
  endpoints can be debugged from the history panel.
- Backups export the full 500-entry history cap instead of silently
  truncating at 100.
- XML responses are pretty-printed with real indentation (the previous
  serializer emitted one line); malformed XML falls back to raw text.
- Single-chunk `text/event-stream` responses render with the streaming
  UI instead of looking like a plain response.
- Abort listeners are detached once a request settles (both the bridge
  and the streaming path).
- Store listing (en) rewritten around searchable keywords: REST API
  tester, Postman alternative, cURL, SSE.

## [1.1.0] — 2026-10-14

### Added

- **Request tabs.** Open several requests at once and switch between them
  like browser tabs — every opened request (tree click, command palette,
  import) gets a tab with a dirty dot for unsaved edits; close with the ×
  or middle click. Tabs of saved requests come back after a reload.
- **The raw body editor is a real code editor now** (CodeMirror): line
  numbers, bracket matching and auto-close, JSON key completion that
  suggests property names already used in the document, theme-aware
  syntax colors, and a read-only lock for bodyless methods. The
  Pretty/Minify buttons and validity pills work as before.
- **Recent URLs in the URL bar.** Focusing the URL input lists the last
  eight distinct URLs from history (variable form included) — one click
  to refill.
- **Response body line filter.** Pretty/Raw views gain a filter box that
  narrows the body to matching lines with a live match count.
- **Double-click a tab to rename** the underlying request (saved requests
  go through the usual conflict check).
- **Retry button on network errors.** The error banner can re-send the
  request without scrolling back to Send.
- Method tags in the tree are fixed-width for vertical alignment, and
  folder rows get a surface tint so the hierarchy reads at a glance.

### Fixed

- Switching requests while a slow response is in flight no longer writes
  that response (or its history entry) into the wrong request's slot.
- Timeouts are reported as timeouts on every transport (direct fetch,
  service worker, streaming) instead of surfacing as "request aborted".
- Duplicating a request from the tree carries auth, scripts and settings
  along; drag-and-drop reorder can insert between siblings instead of
  only at the end; a failed rename reverts the tree label.
- Editing a URL keeps params through mid-typing states; switching
  POST → GET → POST restores the typed body instead of reseeding.
- Large JSON responses (> 1 MB) skip the synchronous pretty-print pass
  that froze the UI; streaming bodies that exactly hit the size cap are
  no longer reported as truncated.
- The script sandbox recovers after a load failure instead of staying
  broken until reload; a disconnecting service worker during a stream
  ends the spinner instead of hanging forever.
- An IndexedDB upgrade blocked by another Pico API tab now surfaces an
  actionable message instead of hanging the app silently.
- Keyboard shortcuts no longer fire behind open modals, drawers or
  popovers; "New" asks before discarding unsaved edits, including edits
  living in a background unsaved tab.
- Empty-value headers are sent as-is instead of being silently dropped;
  `#fragment?query` URLs no longer leak the fragment into Params.

### Changed

- Dark theme: tertiary text contrast raised, error red desaturated.
- Response panel and body toolbar spacing tightened; history empty state
  gains a "clear filters" shortcut.

### Removed

- **Undo/redo of request edits.** Field-level undo duplicated the
  browser's native text undo and the draft auto-save, so the buttons,
  ⌘Z/⌘⇧Z shortcuts, and history machinery are gone. Native ⌘Z inside
  inputs keeps working.

## [1.0.8] — 2026-09-08

Correctness and hardening release (full code review pass).

### Fixed

- **Extension network errors were mislabeled as CORS.** A "Failed to fetch"
  that went through the background service worker (where CORS cannot
  happen) surfaced as "Blocked by CORS"; it now reports a connectivity
  problem with an accurate message.
- **cURL import: unknown flags swallowed the URL.** `curl --http1.1
  https://…` consumed the URL as the flag's value and failed with "No URL
  found". Unknown flags no longer eat URL-looking tokens.
- **cURL import: non-Latin1 Basic credentials crashed the import.** `-u
  "user:密码"` hit `btoa`'s Latin1 limit; credentials are now UTF-8 encoded
  (request Basic auth had the same latent bug — fixed there too).
- **cURL import: a bare `%` in urlencoded bodies crashed decoding.** Values
  like "50% off" now import as-is instead of throwing `URIError`.
- **Streaming + multipart body was sent garbled.** The streaming bridge
  path didn't rebuild the base64-transported Blob body the way the normal
  path does.
- **Streaming responses reported the wrong size** for multi-byte content
  (character count instead of byte count) and built the response Blob
  twice.
- **The streaming UI ignored an `Accept: text/event-stream` header**
  written with canonical casing (lookup was lowercase-only).
- `pm.expect().to.eql`: `NaN` now equals `NaN`, and cyclic structures no
  longer hang the script.
- `pm.sendRequest` sub-requests now honor Cancel and the browser-cookie
  setting, consistent with the main request.

### Changed

- The background service worker validates message and port senders before
  proxying fetches (defense-in-depth for the privileged relay).
- API import modal: preview tags ("operations / tags / duplicates
  skipped") are localized instead of hardcoded Chinese; the live preview
  re-parse moved out of a side-effecting computed into a watch.
- JSON / URL syntax highlighting unified into one shared implementation
  (`src/utils/highlight.ts`) so request body, response body, and the URL
  overlay cannot drift apart again.
- Added unit tests for cURL flag parsing, non-Latin1 Basic auth,
  urlencoded fallback, and error classification (privileged vs direct).

### Removed

- 49 unused i18n keys (en/zh), including one advertising a "Postman
  Collection" import the app does not have.
- Dead `inflightStreaming` map, stray `executeStreaming` debug logs, and
  the unused `@codemirror/theme-one-dark` / `@types/js-yaml` dependencies.
  `@codemirror/language` and `@codemirror/autocomplete` are now declared
  dependencies (they were riding transitive resolution).
- ~150 lines of unreachable CSS in ResponsePanel (the code/image/binary
  styles actually live in ResponseBodyRenderer) and a dead `splitUrlParams`
  wrapper in the cURL importer.

### Refactored (behavior-preserving)

- Full readability pass: the duplicated URL-validation block in `send()`
  now shares one `assertHttpUrl` path; transport-body encoding, cookie
  injection, script-context assembly, sibling re-ordering, and the
  undo/redo bodies each collapsed to a single shared implementation.
- AntD drop placement derivation extracted into a pure
  `resolveDropPlacement` (treeUtils) — the tree component's drop handler
  is now ~30 lines.
- The success / streaming-completed response tabs share one
  `ResponseResultTabs` component instead of two near-identical template
  blocks.
- `src/i18n/index.ts` (1,300 lines) split into `types.ts` / `en.ts` /
  `zh-CN.ts` plus a 40-line aggregation entry point.

## [1.0.7] — 2026-09-03

Feature, retention, and performance release.

### Added

- **`pm.sendRequest(url, cb)`** in scripts: fetch another endpoint from a
  pre-request or test script and use the result (Postman-shaped response
  object with `json()/text()/headers()/status`). Routed through the
  extension's request bridge — no CORS limits; sandbox runs proxy the call
  through the host page via a hardened sub-message protocol.
- **`pm.collectionVariables`** now works as a read/write alias over globals
  (previously a console warning). Documented mapping in the README.
- **Postman-style assertions**: `pm.response.to.have.header()/body()`,
  status getters (`to.be.ok/created/accepted/badRequest/unauthorized/
  forbidden/notFound/serverError`), and `pm.expect().to.eql/equal/include/
  a/an` plus `to.be.empty/null/undefined/defined/exist/true/false`.
- **Collection tree search/filter** by name or URL, with ancestors kept
  visible and auto-expanded while searching.
- **First-run experience**: the app opens automatically right after
  install; the onboarding dialog offers a one-click example request; an
  "Examples / 示例" folder with two sendable requests is seeded once (and
  re-localizes when the UI language changes, unless the user edited it).
- **History "Re-run" now actually re-sends** the request after restoring
  it (method, URL, headers, params, body) into the editor.
- **OpenAPI import resolves local `$ref`s** (`#/components/…` and legacy
  `#/definitions/…`), including nested refs, with cycle protection and a
  summary warning for unresolvable/external refs; schema examples now
  honor `default` and `enum` values.
- **Playable e2e smoke suite** (`npm run test:e2e`): Playwright config +
  local fixture server covering the install→send→response golden path.

### Changed

- **JSON tree rewritten as a lazy recursive renderer**: arbitrarily large
  responses open instantly (containers materialize only when expanded,
  wide containers stay collapsed by default) — the 10k-node tree
  disablement is gone.
- **Store summaries lead with privacy** (en/zh): "Data stays local: no
  account, no tracking."
- Import-dialog errors are localized (en/zh); duplicate cURL imports
  auto-number ("Imported cURL 2") instead of failing.

### Fixed

- Timing breakdown on re-sent requests showed the PREVIOUS run's numbers
  (resource-timing entry selection).
- `pm.expect(number).to.be.empty` incorrectly passed; it now fails
  (chai semantics).
- Import conflicts leaked raw i18n machine codes (`requestNameConflict:…`)
  into the UI.
- History grows unbounded in IndexedDB — entries are now pruned to the
  newest 500 after each write.
- Duplicate-cURL import name collision (see above).
- Dev-page favicon 404.

## [1.0.6] — 2026-08-29

Store visibility release.

### Changed

- **Extension name now leads with search keywords**: "HTTP & REST Client -
  Pico API" (was "Pico API - HTTP & REST Client"). Update the store listing
  names for every language to match.

### Added

- **One-time rating prompt**: after 15 successful sends, a single
  dismissible dialog links to the Chrome Web Store review page. Never
  shown twice; counts and state live in localStorage.
- Feedback link in Settings now points to the real store review URL.

## [1.0.5] — 2026-08-26

Stability and polish release: streaming memory caps, Postman-compatible
`pm.variables`, i18n error messages, narrow-window layout fixes, and a
product landing page.

### Added

- **`pm.variables.get/set/unset`** in scripts: Postman-style request-scoped
  local variables — resolved in the request URL/headers/body after the
  pre-request script runs, never persisted (scope order local > environment
  > globals).
- **History batch delete**: multi-select checkboxes with a confirm dialog,
  alongside the existing per-entry delete and clear-all.
- **Empty-state actions**: the collection tree and response panel empty
  states now offer "New Request" / "New Folder" / "Send" buttons.
- **Product landing page** (`docs/`) with full SEO metadata (OG, Twitter
  Card, JSON-LD), relocated privacy policy, and rewritten bilingual README.

### Fixed

- **Streaming responses now honor the max-response-size cap** — previously
  the streaming path bypassed it entirely and grew without bound; oversized
  streams are truncated at an exact byte boundary (multi-byte UTF-8 safe).
- **Header names deduplicated case-insensitively** — `Content-Type` and
  `content-type` no longer silently coexist; duplicates are surfaced as
  virtual rows.
- **Sandbox postMessage hardened**: both directions verify `event.source`,
  so a foreign window can neither trigger script execution nor inject
  results.
- **Pre-request script variables usable in the URL**: the unresolved-variable
  check now runs after the pre-request script instead of before it.
- **Command palette close paths repaired** — Esc / overlay click / executing
  a command previously left the palette open; focus is now also restored to
  the previously focused element. `⌘K` now works while typing in an input.
- **Timeouts surface as timeouts** — an aborted-by-timeout request showed
  Chrome's raw "signal is aborted without reason"; it now reports a
  localized timeout error with the matching hint.
- **Import dialog no longer overflows** on narrow windows — the mode switch
  and URL/file import actions are laid out on separate rows; the URL input
  flexes to the available width.
- **form-data file rows** no longer overflow narrow panels: the filename
  cell shrinks with ellipsis truncation and column tracks use `minmax()`.
- **Copy-as-cURL exports resolved variables** (previously raw `{{baseUrl}}`
  placeholders), and `{{var}}` placeholders stay readable in the URL bar
  instead of appearing percent-encoded.
- **Response panel tab state**: switching from a request with test results
  to one without no longer leaves the panel blank (dangling active tab).
- Full functional test pass (26 unit tests) plus a number of smaller i18n
  placeholder gaps closed (auth form, urlencoded table, JSON tree tooltip).

## [1.0.0] — 2026-07-08

First Chrome Web Store release. Stable API surface, no known crashes, full
feature set for an MVP REST client + network capture.

> **Note (2026-12):** two features announced below were later removed and no
> longer exist in current versions: **Network capture** (Chrome debugger
> attachment) and the **Side panel UI** (`sidepanel.html`) — the app now runs
> as a full options tab. The undo/redo shortcuts and the original bird logo
> are also gone (undo/redo removed in 1.1.0; paper-plane logo since 2.2.0).

### Added

- **Side panel UI**: the entire app lives in Chrome's side panel
  (`sidepanel.html`); a "fullscreen" button pops out to a full options
  tab (`options.html`) when more room is needed.
- **Tree-structured collection**: organize saved requests into folders
  (up to 5 levels deep). Drag to reorder, rename in place, full-tree
  search.
- **Request builder**: every HTTP method, headers, query params, body
  formats (urlencoded, raw JSON, raw XML, raw text). Content-Type
  auto-detection. URL variables (`{{var}}`) highlighted live.
- **Response viewer**: three view modes — JSON tree with copy-path,
  syntax-highlighted raw, and Pretty. Status, timing breakdown
  (DNS/connect/TLS/wait/receive), response size, MIME, and Set-Cookie
  headers all surfaced separately.
- **Network capture**: attach Chrome's debugger to any tab to observe
  Fetch/XHR traffic live. Replay any captured request into the editor
  with one click. Filter "API only" or "all traffic". The debugger
  attaches only while a capture session is active and detaches on stop,
  tab close, or service worker suspension.
- **Environments and variables**: define variables scoped per
  environment, switch from the sidebar or via `⌘⇧K`. Live URL-bar
  highlighting of `{{var}}` placeholders.
- **Import**: paste cURL, drop an OpenAPI document, or import a Postman
  Collection — requests are reconstructed into the tree.
- **Export**: ship the whole collection (or a single folder / request)
  as an OpenAPI document for sharing.
- **History**: every sent request is kept (capped) with full request
  and response. Resend or open as a new draft.
- **Templates**: save a request as a template; stamp new ones from it.
- **Keyboard shortcuts**:
  - `⌘⇧P` — open command palette
  - `⌘⇧H` — open history
  - `⌘⇧K` — quick switch environment
  - `⌘⏎` — send request (from the URL bar)
  - `⌘S` — save current draft
  - `⌘Z` / `⌘⇧Z` — undo / redo
- **Themes**: light, dark, eye-comfort — three palettes tuned for long
  debugging sessions.
- **i18n**: English and Simplified Chinese, auto-detected from browser
  language.
- **Browser cookies**: opt-in, per-request toggle to inject the
  browser's session cookies as a `Cookie` header on outgoing requests.
- **Data backup / restore**: export the whole local DB to a JSON file
  and re-import on another machine.

### Brand

- Name: **Pico API** (short: **Pico**)
- Pronunciation: "PEE-co" (rhymes with "echo")
- Tagline: "The smallest meaningful unit of a REST client."
- Palette anchor: cyan/teal `#00C9A7`
- Custom logo: stylized bird carrying a camera (brand mark in
  `public/icons/logo.svg`).

### Security & Privacy

- **No analytics, no telemetry, no third-party scripts.**
- All user data stored locally in IndexedDB and `chrome.storage.local`.
- Network capture runs entirely in-memory; captured traffic never
  written to disk.
- Cookie access is opt-in per request; the extension never sets or
  deletes cookies.
- Strict CSP: `script-src 'self'; object-src 'self'`.
- See `store/PRIVACY.md` for the full privacy policy.

### Known Limitations

- Capture feature cannot attach to a tab that already has DevTools
  open — Chrome forbids two debuggers. The extension surfaces this as
  a clear error.
- WebSocket / SSE responses are not captured in this release; only
  Fetch/XHR are surfaced.
- The 16×16 toolbar icon reduces the logo to a teal blob with a white
  P — small-size detail (eye, camera LED) blends into the mass. This
  is unavoidable at 16×16 and reads correctly from 32×32 upward.

## [0.2.0] — 2026-06

Internal alpha. Project renamed to Pico API, design tokens introduced,
side panel layout finalized. Not submitted to the Chrome Web Store.

## [0.1.0] — 2026-05

Initial prototype. Basic request/response flow, IndexedDB persistence,
folder tree. No capture, no environments, no i18n.
