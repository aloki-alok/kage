export const STEPS = ['hello', 'name', 'home', 'notify', 'connect', 'task'] as const
export type StepName = (typeof STEPS)[number]
export const STEPS_WITH_PHONE: readonly (StepName | 'phone')[] = [...STEPS.slice(0, -1), 'phone', ...STEPS.slice(-1)]

export const NAME_MAX = 21
const SETTLE_MS = 280

export const cleanName = (raw: string) => raw.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, NAME_MAX)
export const shadowName = (raw: string) => cleanName(raw) || 'kage'

export const canStep = (now: number, stepAt: number, fromClick: boolean) => !fromClick || now - stepAt >= SETTLE_MS

export const stepFrom = (step: number, by: 1 | -1) => Math.max(0, Math.min(STEPS.length - 1, step + by))

export const cleanPhone = (raw: string) => raw.replace(/[^0-9+()\- ]/g, '').slice(0, 24)

export function phoneProblem(raw: string): string | undefined {
  const text = raw.trim()
  if (!text) return undefined
  const digits = text.replace(/\D/g, '').length
  if (!text.startsWith('+') || digits < 7 || digits > 15) return 'Enter the number with its country code, like +1 555 010 0000.'
  return undefined
}

export type HeroPiece = { x: number; y: number; dx: number; dy: number; opacity: number; delay: number; size: number; mark?: string }

export function heroPieces(): HeroPiece[] {
  let seed = 11
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  return Array.from({ length: 40 }, () => {
    const angle = next() * Math.PI * 2, reach = 40 + next() * 150
    const x = 220 + Math.cos(angle) * reach * 1.4, y = 100 + Math.sin(angle) * reach * 0.55
    const dx = 220 - x, dy = 100 - y
    const opacity = 0.18 + next() * 0.6
    const delay = Math.round(Math.hypot(dx, dy) * 1.2)
    const mark = next() < 0.22 ? '+*×·'[Math.floor(next() * 4)] : undefined
    const size = mark ? 14 : [3, 4, 5][Math.floor(next() * 3)] ?? 4
    return { x, y, dx, dy, opacity, delay, size, ...(mark && { mark }) }
  })
}
