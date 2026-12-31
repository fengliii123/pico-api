// Default factories for nested request sub-objects.
// Centralised so that adding/removing a RequestSettings field doesn't
// require hunting literals across stores, components, and importers.

import type { RequestSettings } from './types'

export function defaultRequestSettings(): RequestSettings {
  return { timeout: 0, followRedirects: true, maxResponseSize: 100 }
}

// A per-request 0 means "inherit the global default"; a global 0 means off.
export function applyGlobalSettingDefaults(
  settings: RequestSettings,
  globals: { timeoutMs: number; maxResponseSizeMb: number }
): RequestSettings {
  return {
    ...settings,
    timeout: settings.timeout || globals.timeoutMs,
    maxResponseSize: settings.maxResponseSize || globals.maxResponseSizeMb
  }
}