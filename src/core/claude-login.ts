import type { Line } from './doctor.ts'

export type ClaudeLogin = { kind: 'token'; savedAt?: number } | { kind: 'login'; endsAt?: number } | { kind: 'signed-out' }

const DAY = 86_400_000
const TOKEN_DAYS = 365
const WARN_DAYS = 14
const NEW_TOKEN = 'Run claude setup-token, then kage login'

const day = (t: number) => new Date(t).toISOString().slice(0, 10)

function loginEndsAt(login: ClaudeLogin): number | undefined {
  if (login.kind === 'token') return login.savedAt === undefined ? undefined : login.savedAt + TOKEN_DAYS * DAY
  if (login.kind === 'login') return login.endsAt
}

function whoseAndFix(login: ClaudeLogin): [string, string] {
  return login.kind === 'token' ? ["Kage's own Claude login", NEW_TOKEN] : ['your Claude login', 'Run claude auth login']
}

export function loginWarning(login: ClaudeLogin, now: number): string | undefined {
  if (login.kind === 'signed-out') return `Claude Code is signed out, so Kage cannot work. ${NEW_TOKEN}`
  const endsAt = loginEndsAt(login)
  if (login.kind === 'token' && endsAt === undefined) return `Kage's own Claude login was saved before Kage counted its year, so Kage cannot warn before it ends. ${NEW_TOKEN}`
  if (endsAt === undefined) return
  const [whose, fix] = whoseAndFix(login)
  if (endsAt <= now) return `${whose} ended on ${day(endsAt)}, so Kage cannot work. ${fix}`
  const daysLeft = Math.ceil((endsAt - now) / DAY)
  if (daysLeft <= WARN_DAYS) return `${whose} ends on ${day(endsAt)}, in ${daysLeft} day${daysLeft === 1 ? '' : 's'}. ${fix}`
}

function loginApp(login: ClaudeLogin, ended: boolean) {
  if (login.kind === 'token') return { say: ended ? "Kage's own Claude login has ended. Replace its token under Kage's own Claude login." : "Kage's own Claude login needs a new token soon. Replace it under Kage's own Claude login." }
  return { say: ended ? 'Claude Code is signed out, so Kage cannot work.' : 'Your Claude sign-in ends soon. Sign in again.', fix: { run: 'claude-sign-in' as const } }
}

export function loginLine(login: ClaudeLogin, now: number): Line {
  const warning = loginWarning(login, now)
  const endsAt = loginEndsAt(login)
  const ended = login.kind === 'signed-out' || (endsAt !== undefined && endsAt <= now)
  if (warning) return { kind: ended ? 'fail' : 'note', text: warning, app: loginApp(login, ended) }
  if (endsAt === undefined) return { kind: 'ok', text: 'Claude Code is signed in' }
  return { kind: 'ok', text: `${whoseAndFix(login)[0]} ends on ${day(endsAt)}` }
}

export function loginFromStatus(json: string): ClaudeLogin | undefined {
  let status: unknown
  try { status = JSON.parse(json) } catch { return }
  if (!status || typeof status !== 'object') return
  const { loggedIn, loginExpiresAt } = status as { loggedIn?: unknown; loginExpiresAt?: unknown }
  if (typeof loggedIn !== 'boolean') return
  if (!loggedIn) return { kind: 'signed-out' }
  const endsAt = typeof loginExpiresAt === 'string' ? Date.parse(loginExpiresAt) : NaN
  return Number.isNaN(endsAt) ? { kind: 'login' } : { kind: 'login', endsAt }
}
