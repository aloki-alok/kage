import { spawn } from 'node:child_process'
import { stripVTControlCharacters } from 'node:util'
import type { AppReport, AppRun } from '../core/app-contract.ts'
import { APP_REPORT_ENV, BUSY, failedReport, readReport } from '../core/app-report.ts'
import { claudeBin } from './claude-bin.ts'

export type AppRunner = (name: AppRun) => Promise<AppReport>

export const ARGS: Record<AppRun, string[]> = { start: ['start'], stop: ['stop'], restart: ['restart'], update: ['update'], check: ['doctor'], tunnel: ['tunnel', 'on'], 'pair-chrome': ['connector', 'on', 'browser', '--reinstall'], tailscale: [], 'claude-status': [], 'claude-sign-in': [], 'claude-sign-in-cancel': [] }

type Others = Partial<Record<AppRun, [string, string[]]>>
const others = (env: NodeJS.ProcessEnv): Others => ({ tailscale: ['open', ['-a', 'Tailscale']], 'claude-status': [claudeBin(env), ['auth', 'status', '--json']], 'claude-sign-in': [claudeBin(env), ['auth', 'login']] })

const SHORT_MS = 120_000
const INSTALL_MS = 10 * 60_000
const SIGN_IN_MS = 5 * 60_000
const STATUS_MS = 15_000
const MOST_MS: Partial<Record<AppRun, number>> = { update: INSTALL_MS, 'claude-status': STATUS_MS, 'claude-sign-in': SIGN_IN_MS }

function stopAll(pid: number | undefined) {
  if (pid === undefined) return
  try { process.kill(-pid, 'SIGTERM') } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ESRCH') throw e }
}

function runToEnd([command, args]: [string, string[]], name: AppRun, env: NodeJS.ProcessEnv, mostMs: number, began?: (pid: number | undefined) => void): Promise<AppReport> {
  return new Promise(done => {
    const p = spawn(command, args, { env: { ...env, [APP_REPORT_ENV]: '1' }, detached: true, stdio: [name === 'claude-sign-in' ? 'pipe' : 'ignore', 'pipe', 'pipe'] })
    began?.(p.pid)
    let out = '', err = '', late = false
    const timer = setTimeout(() => { late = true; stopAll(p.pid) }, mostMs)
    p.stdout?.on('data', c => { out += String(c) })
    p.stderr?.on('data', c => { err += String(c) })
    p.on('error', e => { clearTimeout(timer); done(failedReport('Kage could not start that. Try again.', e.message)) })
    p.on('close', code => {
      clearTimeout(timer)
      done(readReport(name, { ok: code === 0 && !late, out: stripVTControlCharacters(`${out}\n${err}`), late }))
    })
  })
}

export function appRunner(o: { command: string; env: NodeJS.ProcessEnv; mostMs?: number; others?: Others }): AppRunner {
  const busy = new Set<AppRun>()
  let signingIn: number | undefined
  const stopSignIn = () => { stopAll(signingIn); signingIn = undefined }
  const start = (name: AppRun, began?: (pid: number | undefined) => void) =>
    runToEnd({ ...others(o.env), ...o.others }[name] ?? [o.command, ARGS[name]], name, o.env, o.mostMs ?? MOST_MS[name] ?? SHORT_MS, began)
  return async name => {
    if (name === 'claude-status') return start(name)
    if (name === 'claude-sign-in-cancel') { stopSignIn(); return readReport(name, { ok: true, out: '', late: false }) }
    if (name === 'claude-sign-in') { stopSignIn(); return start(name, pid => { signingIn = pid }) }
    if (busy.has('start')) return failedReport(BUSY)
    busy.add('start')
    try { return await start(name) } finally { busy.delete('start') }
  }
}
