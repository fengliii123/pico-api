import { describe, it, expect } from 'vitest'
import { applyGlobalSettingDefaults } from '../../src/core/defaults'

describe('applyGlobalSettingDefaults', () => {
  it('per-request 0 inherits the global value', () => {
    const r = applyGlobalSettingDefaults(
      { timeout: 0, followRedirects: true, maxResponseSize: 0 },
      { timeoutMs: 5000, maxResponseSizeMb: 20 }
    )
    expect(r.timeout).toBe(5000)
    expect(r.maxResponseSize).toBe(20)
  })

  it('non-zero request values win over globals', () => {
    const r = applyGlobalSettingDefaults(
      { timeout: 1000, followRedirects: true, maxResponseSize: 5 },
      { timeoutMs: 5000, maxResponseSizeMb: 20 }
    )
    expect(r.timeout).toBe(1000)
    expect(r.maxResponseSize).toBe(5)
  })

  it('global 0 keeps the inherit-off semantics', () => {
    const r = applyGlobalSettingDefaults(
      { timeout: 0, followRedirects: true, maxResponseSize: 0 },
      { timeoutMs: 0, maxResponseSizeMb: 0 }
    )
    expect(r.timeout).toBe(0)
    expect(r.maxResponseSize).toBe(0)
  })

  it('does not mutate the input settings', () => {
    const input = { timeout: 0, followRedirects: true, maxResponseSize: 0 }
    applyGlobalSettingDefaults(input, { timeoutMs: 5000, maxResponseSizeMb: 20 })
    expect(input.timeout).toBe(0)
    expect(input.maxResponseSize).toBe(0)
  })
})
