// Line-level text diff (unified view). LCS over lines with two pragmatic
// guards so huge JSON bodies stay responsive:
//  - common prefix/suffix is trimmed before the DP (typical edits differ in
//    the middle only, which collapses the table dramatically);
//  - the remaining middle is capped (head+tail halves with an ellipsis
//    marker) so the DP never allocates more than ~800×800 cells.

export interface DiffLine {
  type: 'same' | 'add' | 'del'
  text: string
}

const DP_CAP = 800

export function diffLines(a: string[], b: string[]): DiffLine[] {
  const n = a.length
  const m = b.length
  const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) {
    const row = dp[i]!
    const next = dp[i + 1]!
    for (let j = m - 1; j >= 0; j--) {
      row[j] = a[i] === b[j] ? next[j + 1]! + 1 : Math.max(next[j]!, row[j + 1]!)
    }
  }
  const out: DiffLine[] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push({ type: 'same', text: a[i]! })
      i++
      j++
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
      out.push({ type: 'del', text: a[i]! })
      i++
    } else {
      out.push({ type: 'add', text: b[j]! })
      j++
    }
  }
  while (i < n) out.push({ type: 'del', text: a[i++]! })
  while (j < m) out.push({ type: 'add', text: b[j++]! })
  return out
}

function capLines(lines: string[], cap: number): string[] {
  if (lines.length <= cap) return lines
  const half = Math.floor(cap / 2)
  return [...lines.slice(0, half), '…', ...lines.slice(-half)]
}

export function diffText(
  oldText: string,
  newText: string,
  maxLines = 3000
): { lines: DiffLine[]; truncated: boolean } {
  const a = oldText.split('\n')
  const b = newText.split('\n')
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let endA = a.length
  let endB = b.length
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--
    endB--
  }
  const midA = a.slice(start, endA)
  const midB = b.slice(start, endB)
  const truncated = midA.length > DP_CAP || midB.length > DP_CAP
  const mid = truncated
    ? diffLines(capLines(midA, DP_CAP), capLines(midB, DP_CAP))
    : diffLines(midA, midB)
  const lines: DiffLine[] = [
    ...a.slice(0, start).map(text => ({ type: 'same' as const, text })),
    ...mid,
    ...a.slice(endA).map(text => ({ type: 'same' as const, text }))
  ]
  return {
    lines,
    truncated: truncated || lines.length > maxLines
  }
}
