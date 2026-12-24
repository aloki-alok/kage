import { spawn } from 'node:child_process'
import { stripVTControlCharacters } from 'node:util'
import type { AppReport, AppRun } from '../core/app-contract.ts'
import { APP_REPORT_ENV, BUSY, failedReport, readReport } from '../core/app-report.ts'

export type AppRunner = (name: AppRun) => Promise<AppReport>

export const ARGS: Record<AppRun, string[]> = { start: ['start'], restart: ['restart'], update: ['update'], check: ['doctor'], tunnel: ['tunnel', 'on'], 'pair-chrome': ['connector', 'on', 'browser', '--reinstall'] }

const SHORT_MS = 120_000
const INSTALL_MS = 10 * 60_000

function stopAll(pid: number | undefined) {
  if (pid === undefined) return
  try { process.kill(-pid, 'SIGTERM') } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ESRCH') throw e }
}

function runToEnd(command: string, name: AppRun, env: NodeJS.ProcessEnv, mostMs: number): Promise<AppReport> {
  return new Promise(done => {
    const p = spawn(command, ARGS[name], { env: { ...env, [APP_REPORT_ENV]: '1' }, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = '', err = '', late = false
    const timer = setTimeout(() => { late = true; stopAll(p.pid) }, mostMs)
    p.stdout.on('data', c => { out += String(c) })
    p.stderr.on('data', c => { err += String(c) })
    p.on('error', e => { clearTimeout(timer); done(failedReport('Kage could not start that. Try again.', e.message)) })
    p.on('close', code => {
      clearTimeout(timer)
      done(readReport(name, { ok: code === 0 && !late, out: stripVTControlCharacters(`${out}\n${err}`), late }))
    })
  })
}

export function appRunner(o: { command: string; env: NodeJS.ProcessEnv; mostMs?: number }): AppRunner {
  let busy = false
  return async name => {
    if (busy) return failedReport(BUSY)
    busy = true
    try { return await runToEnd(o.command, name, o.env, o.mostMs ?? (name === 'update' ? INSTALL_MS : SHORT_MS)) } finally { busy = false }
  }
}
