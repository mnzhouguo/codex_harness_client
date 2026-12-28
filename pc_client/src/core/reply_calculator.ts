type Slider = { label: string; unit: string; value: number; min: number; max: number; step: number | 'any' }
type Result = { label: string; unit: string; value: number; formula: string }

// Only evaluate bounded data in declaration order. No expression language or script execution.
export function calculateReply(source: string, edits: ReadonlyMap<string, number>) {
  if (source.length > 4096) return null
  let spec: unknown
  try {
    spec = JSON.parse(source)
  } catch {
    return null
  }
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) return null
  const entries = Object.entries(spec)
  if (entries.length > 16) return null
  const sliders: Slider[] = []
  const results: Result[] = []
  const values = new Map<string, number>()
  const resolve = (x: unknown) =>
    typeof x === 'number' ? x : typeof x === 'string' ? values.get(x) : undefined
  for (const [label, row] of entries) {
    if (!label.trim() || label.length > 48 || !Array.isArray(row) || row.length !== 4) return null
    const [a, op, b, unit] = row
    if (typeof unit !== 'string' || unit.length > 12) return null
    if (typeof op === 'number') {
      if (![a, op, b].every(Number.isFinite) || op >= b || a < op || a > b) return null
      const value = Math.max(op, Math.min(b, edits.get(label) ?? a))
      sliders.push({
        label,
        unit,
        value,
        min: op,
        max: b,
        step: [a, op, b].every(Number.isInteger) ? 1 : 'any',
      })
      values.set(label, value)
      continue
    }
    const x = resolve(a)
    const y = resolve(b)
    if (x === undefined || y === undefined) return null
    let value: number
    switch (op) {
      case '+':
        value = x + y
        break
      case '-':
        value = x - y
        break
      case '*':
        value = x * y
        break
      case '/':
        value = x / y
        break
      default:
        return null
    }
    values.set(label, value)
    results.push({ label, unit, value, formula: [a, op, b].join(' ') })
  }
  return sliders.length && results.length ? { sliders, results } : null
}
