import { describe, it, expect } from 'vitest'
import { parseSseEvents } from '../../src/core/sse'

describe('parseSseEvents', () => {
  it('dispatches on blank lines and defaults event name to message', () => {
    const events = parseSseEvents('data: hello\n\ndata: world\n\n')
    expect(events).toEqual([
      { event: 'message', data: 'hello' },
      { event: 'message', data: 'world' }
    ])
  })

  it('joins multiple data lines with newline and strips one leading space', () => {
    const events = parseSseEvents('data: line1\ndata:line2\n\n')
    expect(events).toEqual([{ event: 'message', data: 'line1\nline2' }])
  })

  it('reads event, id, and retry fields; id persists across events', () => {
    const text = 'event: put\nid: 42\nretry: 3000\ndata: first\n\n\nid: 43\ndata: second\n\n'
    const events = parseSseEvents(text)
    expect(events).toEqual([
      { event: 'put', data: 'first', id: '42', retry: 3000 },
      { event: 'message', data: 'second', id: '43', retry: 3000 }
    ])
  })

  it('ignores comment lines and unknown fields', () => {
    const events = parseSseEvents(': ping\n:keep-alive\nfoo: bar\ndata: ok\n\n')
    expect(events).toEqual([{ event: 'message', data: 'ok' }])
  })

  it('handles CRLF and CR line terminators', () => {
    expect(parseSseEvents('data: a\r\ndata: b\r\r')).toEqual([{ event: 'message', data: 'a\nb' }])
  })

  it('surfaces a trailing unterminated event mid-stream', () => {
    expect(parseSseEvents('event: delta\ndata: partial')).toEqual([
      { event: 'delta', data: 'partial' }
    ])
  })

  it('an event with fields but no data lines is not dispatched', () => {
    expect(parseSseEvents('event: silent\nid: 1\n\n')).toEqual([])
  })

  it('plain JSON / NDJSON content parses to no events', () => {
    expect(parseSseEvents('{"delta": "x"}\n{"delta": "y"}\n')).toEqual([])
    expect(parseSseEvents('')).toEqual([])
  })

  it('non-numeric retry is ignored', () => {
    const events = parseSseEvents('retry: soon\ndata: x\n\n')
    expect(events).toEqual([{ event: 'message', data: 'x' }])
  })
})
