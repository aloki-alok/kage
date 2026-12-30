import type { Tokens } from './ledgers.ts'

export const weighted = (t: Tokens) => t.input + 2 * t.cacheWrite + 0.05 * t.cacheRead + 5 * t.output
type Paid = { key: string; usd: number; tokens?: Tokens; estimated?: boolean }
export function priceBook(rows: Paid[]) {
  const rates = new Map<string, number>()
  let last: number | undefined
  const note = ({ key, usd, tokens, estimated }: Paid) => {
    const weight = tokens ? weighted(tokens) : 0
    if (!estimated && usd > 0 && weight > 0) rates.set(key, last = usd / weight)
  }
  rows.forEach(note)
  const estimate = (key: string, tokens: Tokens | undefined, total: number) => {
    const rate = rates.get(key) ?? last, weight = tokens ? weighted(tokens) : 0
    return rate && weight ? Math.min(Math.round(rate * weight * 1e6) / 1e6, total) : total
  }
  return { note, estimate }
}
