import type { AppFix, AppProblem, AppReport, AppRun } from './app-contract.ts'
import type { Line } from './doctor.ts'
import { findSecret } from './outbound.ts'
import { namesTerminal } from './terminal-words.ts'

export const APP_REPORT_ENV = 'KAGE_APP_REPORT'
const MARK = 'kage-app-lines '
const UNKNOWN = 'Something here needs attention. Press Copy details to share what Kage saw.'
export const FAILED = 'Kage could not do that. Try again.'
export const BUSY = 'Kage is still busy with the last one. Try again in a moment.'
const TOO_LONG: Partial<Record<AppRun, string>> = { restart: 'Kage is still working, so it did not restart. Press Restart again when it is quiet.' }
const TOOK_TOO_LONG = 'That took too long, so it was stopped.'
const DONE: Record<AppRun, string> = {
  start: 'Kage is starting.', restart: 'Kage is restarting.', update: 'The update is done.', check: 'Everything is working.',
  tunnel: 'Tailscale is ready.', 'pair-chrome': 'Chrome is ready to pair.',
  tailscale: 'Tailscale is open.',
  'claude-sign-in': 'You are signed in to Claude.',
}

const AFTER: Partial<Record<AppRun, AppProblem>> = { tailscale: { say: 'Sign in there, then try the address again.', tone: 'todo', fix: { run: 'tunnel' } } }

const NOT_SIGNED_IN = 'The sign-in did not finish. Press Sign in to Claude again, and finish in the browser that opens.'

export const appLines = (lines: Line[]) => `${MARK}${JSON.stringify(lines)}`

const safe = (text: string) => { const kind = findSecret(text); return kind ? `A line that holds a ${kind} was left out.` : text }
const details = (text: string) => ({ details: text.split('\n').map(safe).join('\n') })
const plain = (text: string) => !namesTerminal(text) && !findSecret(text)
const clean = (text: string) => text.split('\n').map(l => l.replace(/^\s*[✦◆·]\s*/, '').trim()).filter(Boolean)

function problemOf(l: Line): AppProblem {
  const say = l.app?.say ?? (plain(l.text) ? l.text : UNKNOWN)
  return { say, tone: l.kind === 'fail' ? 'bad' : 'todo', ...l.app?.fix && { fix: l.app.fix }, ...say !== l.text && details(l.text) }
}

const attention = (n: number) => n === 1 ? '1 thing needs attention.' : `${n} things need attention.`

function fromLines(run: AppRun, ok: boolean, lines: Line[]): AppReport {
  const problems = lines.filter(l => l.kind !== 'ok' && l.kind !== 'fixed').map(problemOf)
  const fine = lines.filter(l => l.kind === 'ok' || l.kind === 'fixed').map(l => l.app?.say ?? l.text).filter(plain)
  const bad = problems.filter(p => p.tone === 'bad').length
  return { ok: ok && !bad, summary: bad ? attention(bad) : ok ? DONE[run] : FAILED, fine, problems }
}

export const failedReport = (say: string, text?: string, fix?: AppFix): AppReport =>
  ({ ok: false, summary: say, fine: [], problems: text ? [{ say: 'Press Copy details to share what Kage saw.', tone: 'bad', ...fix && { fix }, ...details(text) }] : [] })

function fromWords(run: AppRun, ok: boolean, out: string[]): AppReport {
  if (ok) return { ok, summary: DONE[run], fine: out.filter(plain), problems: AFTER[run] ? [AFTER[run]] : [] }
  const last = out.filter(plain).at(-1)
  return failedReport(last ?? FAILED, out.join('\n') || undefined, run === 'check' ? undefined : { run: 'check' })
}

export function readReport(run: AppRun, ran: { ok: boolean; out: string; late: boolean }): AppReport {
  if (run === 'claude-sign-in') return ran.ok ? fromWords(run, true, []) : failedReport(NOT_SIGNED_IN)
  const all = clean(ran.out)
  const sent = all.findLast(l => l.startsWith(MARK))
  if (ran.late) return failedReport(TOO_LONG[run] ?? TOOK_TOO_LONG, all.join('\n') || undefined)
  if (!sent) return fromWords(run, ran.ok, all.slice(-60))
  return fromLines(run, ran.ok, JSON.parse(sent.slice(MARK.length)) as Line[])
}
