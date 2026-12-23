import { spawn } from 'node:child_process'
import { stripVTControlCharacters } from 'node:util'
import type { AppRun } from '../core/app-contract.ts'

type Ran = { ok: boolean; lines: string[] }
export type AppRunner = (name: AppRun) => Promise<Ran>

const ARGS: Record<AppRun, string[]> = { start: ['start'], restart: ['restart'], update: ['update'], check: ['doctor'], tunnel: ['tunnel', 'on'], 'pair-chrome': ['connector', 'on', 'browser'] }

const linesOf = (text: string) => stripVTControlCharacters(text).split('\n').map(l => l.trim()).filter(Boolean).slice(-60)

const SHORT_MS = 120_000
const INSTALL_MS = 10 * 60_000
const TOO_LONG: Partial<Record<AppRun, string>> = { restart: 'Kage is still working, so it did not restart. Press Restart again when it is quiet.' }

function stopAll(pid: number | undefined) {
  if (pid === undefined) return
  try { process.kill(-pid, 'SIGTERM') } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ESRCH') throw e }
}

function runToEnd(command: string, name: AppRun, env: NodeJS.ProcessEnv, mostMs: number): Promise<Ran> {
  return new Promise(done => {
    const p = spawn(command, ARGS[name], { env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = '', err = '', late = false
    const timer = setTimeout(() => { late = true; stopAll(p.pid) }, mostMs)
    p.stdout.on('data', c => { out += String(c) })
    p.stderr.on('data', c => { err += String(c) })
    p.on('error', e => { clearTimeout(timer); done({ ok: false, lines: [e.message] }) })
    p.on('close', code => {
      clearTimeout(timer)
      done({ ok: code === 0 && !late, lines: [...linesOf(`${out}\n${err}`), ...late ? [TOO_LONG[name] ?? 'That took too long, so it was stopped.'] : []] })
    })
  })
}

export function appRunner(o: { command: string; env: NodeJS.ProcessEnv; mostMs?: number }): AppRunner {
  let busy = false
  return async name => {
    if (busy) return { ok: false, lines: ['Kage is still busy with the last one. Try again in a moment.'] }
    busy = true
    try { return await runToEnd(o.command, name, o.env, o.mostMs ?? (name === 'update' ? INSTALL_MS : SHORT_MS)) } finally { busy = false }
  }
}
