// Shared HTTP-method → color map used by MethodDropdown, collection tree,
// and history badges so method colors stay consistent across the UI.
//
// Values are CSS variables, not raw hex: light themes need darkened
// text-on-light colors (AA 4.5:1) while the dark theme re-brightens them
// — theme.css defines --method-* per theme. Inline `style="color: var(--)"`
// works in all three consumers.
export const METHOD_COLORS: Record<string, string> = {
  GET: 'var(--method-get)',
  POST: 'var(--method-post)',
  PUT: 'var(--method-put)',
  PATCH: 'var(--method-patch)',
  DELETE: 'var(--method-delete)',
  HEAD: 'var(--method-generic)',
  OPTIONS: 'var(--method-generic)'
}

export function methodColor(m: string | undefined): string {
  return (m && METHOD_COLORS[m.toUpperCase()]) ?? 'var(--method-generic)'
}
