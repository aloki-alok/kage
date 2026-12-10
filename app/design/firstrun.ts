export const STEPS = ['hello', 'name', 'home', 'notify', 'connect', 'task'] as const
export type StepName = (typeof STEPS)[number]

const NAME_MAX = 20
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
