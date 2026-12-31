// Parser for text/event-stream payloads (W3C server-sent events grammar).
// Pure function so the streaming view and unit tests share one definition.
//
// Grammar notes (per spec):
// - Lines terminate on CR, LF, or CRLF.
// - A blank line dispatches the accumulated event.
// - Lines starting with ':' are comments.
// - Fields: event / data / id / retry; unknown fields are ignored.
// - Multiple data lines join with '\n'.
// - An event whose data buffer is empty is not dispatched.

export interface SseEvent {
  event: string
  data: string
  id?: string
  retry?: number
}

export function parseSseEvents(text: string): SseEvent[] {
  if (!text) return []
  const events: SseEvent[] = []
  let eventName = ''
  let dataLines: string[] = []
  let id: string | undefined
  let retry: number | undefined
  let sawField = false

  const flush = () => {
    if (sawField && dataLines.length > 0) {
      events.push({
        event: eventName || 'message',
        data: dataLines.join('\n'),
        ...(id !== undefined ? { id } : {}),
        ...(retry !== undefined ? { retry } : {})
      })
    }
    eventName = ''
    dataLines = []
    sawField = false
  }

  const lines = text.split(/\r\n|\r|\n/)
  for (const line of lines) {
    if (line === '') {
      flush()
      continue
    }
    if (line.startsWith(':')) continue
    let field: string
    let value: string
    const colon = line.indexOf(':')
    if (colon === -1) {
      field = line
      value = ''
    } else {
      field = line.slice(0, colon)
      value = line.slice(colon + 1)
      if (value.startsWith(' ')) value = value.slice(1)
    }
    sawField = true
    if (field === 'event') {
      eventName = value
    } else if (field === 'data') {
      dataLines.push(value)
    } else if (field === 'id') {
      id = value
    } else if (field === 'retry') {
      const n = Number(value)
      if (Number.isFinite(n)) retry = n
    }
  }
  // A trailing event without its closing blank line still renders live —
  // mid-stream, a half-received event beats a blank panel.
  flush()
  return events
}
