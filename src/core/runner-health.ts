import type { AppWords, Line } from './doctor.ts'
import { oneLine } from './text.ts'

export const RUNNER_FIXES = {
  'start-failed': 'Run kage doctor and do the fix it names. The next message tries again.',
  crashed: 'Run kage doctor and do the fix it names. The next message tries again.',
  'signed-out': 'Claude Code is signed out. Run claude in a terminal on this computer, sign in with /login, then send the message again.',
  'token-refused': "Claude refused Kage's own Claude token. Run claude setup-token, then kage login, then send the message again.",
  account: 'Your Claude account needs attention, such as billing or verification. Fix it at claude.ai, then send the message again.',
  model: 'Kage asked for a model this account cannot use. Run kage doctor, or pick another model in Kage settings.',
} as const
export type RunnerCause = keyof typeof RUNNER_FIXES

const CALL_FIXES: Partial<Record<RunnerCause, string>> = {
  'signed-out': 'Claude is signed out. Sign in to Claude on your computer, then call again.',
  'token-refused': "Claude refused Kage's own Claude token. Replace it on your computer, in Settings, Kage, More options. Then call again.",
  account: 'Your Claude account needs attention, such as billing or verification. Fix it at claude.ai, then call again.',
  model: 'This account cannot use the talking model. Pick another one on your computer, in Settings, Voice, More options. Then call again.',
}
export function callTrouble(error: string | undefined, ownToken: boolean): string | undefined {
  const cause = causeOfError(error, ownToken)
  return cause && CALL_FIXES[cause]
}

const ERROR_CAUSES: Record<string, RunnerCause> = {
  authentication_failed: 'signed-out', oauth_org_not_allowed: 'signed-out', cloud_credential_error: 'signed-out',
  account_on_hold: 'account', verification_required: 'account', billing_error: 'account',
  model_not_found: 'model',
}

export function causeOfError(error: string | undefined, ownToken = false): RunnerCause | undefined {
  const cause = error === undefined ? undefined : ERROR_CAUSES[error]
  return cause === 'signed-out' && ownToken ? 'token-refused' : cause
}

export type RunnerEvent =
  | { kind: 'answered'; at: number }
  | { kind: 'start-failed' | 'crashed'; at: number; detail: string }
  | { kind: 'refused'; at: number; code: string }

export type RunnerHealth =
  | { state: 'unchecked' }
  | { state: 'ready'; at: number }
  | { state: 'failing'; since: number; at: number; cause: RunnerCause; fix: string; detail?: string }

function causeOf(e: Exclude<RunnerEvent, { kind: 'answered' }>, ownToken: boolean): { cause: RunnerCause; detail?: string } {
  if (e.kind === 'refused') return { cause: causeOfError(e.code, ownToken) ?? 'crashed', detail: e.code }
  const detail = oneLine(e.detail).slice(0, 200)
  return { cause: e.kind, ...(detail && { detail }) }
}

export function afterRun(h: RunnerHealth, e: RunnerEvent, ownToken = false): RunnerHealth {
  if (e.kind === 'answered') return { state: 'ready', at: e.at }
  const { cause, detail } = causeOf(e, ownToken)
  return { state: 'failing', since: h.state === 'failing' ? h.since : e.at, at: e.at, cause, fix: RUNNER_FIXES[cause], ...(detail && { detail }) }
}

const REFUSED: Partial<Record<RunnerCause, AppWords>> = {
  'signed-out': { say: 'Claude Code is signed out, so Kage cannot work.', fix: { run: 'claude-sign-in' } },
  'token-refused': { say: "Claude refused Kage's own Claude token. Replace it in Settings, under Kage's Claude token." },
  account: { say: 'Your Claude account needs attention, such as billing or verification. Fix it at claude.ai.' },
  model: { say: 'Kage asked for a model this account cannot use. Pick another one in Settings, then Kage.' },
}
const DOCTOR_FIXES: Partial<Record<RunnerCause, string>> = { model: 'Kage asked for a model this account cannot use. Pick another one with kage config.' }

export function runnerLine(h: RunnerHealth): Line | undefined {
  const app = h.state === 'failing' ? REFUSED[h.cause] : undefined
  if (h.state !== 'failing' || !app) return
  const text = `Claude refused the last task. ${DOCTOR_FIXES[h.cause] ?? h.fix.replace(/, then send the message again\./, '.')} This line clears after the next task that works`
  return { kind: 'fail', text, app }
}

export function runnerRecord(via: 'sdk' | 'panes', ownToken: () => boolean = () => false) {
  let health: RunnerHealth = { state: 'unchecked' }
  return {
    see: (e: RunnerEvent) => { health = afterRun(health, e, ownToken()) },
    now: () => ({ via, ...health }),
  }
}
