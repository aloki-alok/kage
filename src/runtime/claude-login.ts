import { execFile } from 'node:child_process'
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { loginFromStatus, type ClaudeLogin } from '../core/claude-login.ts'
import { claudeBin } from './claude-bin.ts'

const savedFile = (dir: string) => join(dir, 'claude-token-saved')

export function markClaudeTokenSaved(dir: string, now = Date.now()) {
  const file = savedFile(dir), tmp = `${file}.new`
  rmSync(tmp, { force: true })
  writeFileSync(tmp, new Date(now).toISOString(), { mode: 0o600, flag: 'wx' })
  renameSync(tmp, file)
}

export function tokenSavedAt(dir: string): number | undefined {
  let text = ''
  try { text = readFileSync(savedFile(dir), 'utf8').trim() } catch { return }
  const savedAt = Date.parse(text)
  return Number.isNaN(savedAt) ? undefined : savedAt
}

export function readClaudeLogin(o: { dir: string; hasToken: boolean }): Promise<ClaudeLogin | undefined> {
  if (o.hasToken) {
    const savedAt = tokenSavedAt(o.dir)
    return Promise.resolve(savedAt === undefined ? { kind: 'token' } : { kind: 'token', savedAt })
  }
  return new Promise(done => execFile(claudeBin(), ['auth', 'status', '--json'], { timeout: 10_000, encoding: 'utf8' }, (_error, stdout) => done(loginFromStatus(stdout ?? ''))))
}
