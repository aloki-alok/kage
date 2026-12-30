import { spawnSync } from 'node:child_process'
import { createHash, type Hash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { unlinkLinkedPackages } from './hub-log.ts'
import { coreEnv, type Env } from './service-run.ts'
import { setTimeout as sleep } from 'node:timers/promises'
import { uptime } from 'node:os'

type RunNpm = (args: string[]) => boolean
type AppBuild = { ready: true } | { failed: string }

const NOT_SOURCE = new Set(['node_modules', 'dist'])
const BUILT_FROM = '.built-from'
const BUNDLED_FROM_OUTSIDE = join('..', 'src', 'core', 'app-contract.ts')

function hashClosure(hash: Hash, from: string, entry: string) {
  for (const path of importClosure(entry)) hash.update(relative(from, path)).update('\0').update(readFileSync(path)).update('\0')
}

export function codeOf(entry: string): string {
  const hash = createHash('sha256')
  hashClosure(hash, dirname(entry), entry)
  return hash.digest('hex')
}

function sourceHash(appDir: string): string {
  const hash = createHash('sha256')
  const walk = (rel: string) => {
    for (const name of readdirSync(join(appDir, rel)).sort()) {
      if (!rel && NOT_SOURCE.has(name)) continue
      const path = rel ? join(rel, name) : name
      if (statSync(join(appDir, path)).isDirectory()) { walk(path); continue }
      hash.update(path).update('\0').update(readFileSync(join(appDir, path))).update('\0')
    }
  }
  walk('')
  hashClosure(hash, appDir, join(appDir, BUNDLED_FROM_OUTSIDE))
  return hash.digest('hex')
}

function importClosure(entry: string): string[] {
  const seen = new Set<string>()
  const visit = (path: string) => {
    if (seen.has(path) || !existsSync(path)) return
    seen.add(path)
    for (const [, spec] of readFileSync(path, 'utf8').matchAll(/(?:\bfrom\s+|\bimport\s*\(?\s*)['"](\.[^'"]+)['"]/g)) visit(resolve(dirname(path), spec!))
  }
  visit(entry)
  return [...seen].sort()
}

export function builtStamp(dist: string): string | undefined {
  try {
    return readFileSync(join(dist, BUILT_FROM), 'utf8')
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
  }
}

export function unbuiltSource(appDir: string): string | undefined {
  if (!existsSync(join(appDir, 'package.json'))) return undefined
  const source = sourceHash(appDir)
  return builtStamp(join(appDir, 'dist')) === source ? undefined : source
}

export const appIsBuilt = (appDir: string): boolean => !unbuiltSource(appDir)

export function ensureAppBuilt(appDir: string, npm: RunNpm): AppBuild {
  if (appIsBuilt(appDir)) return { ready: true }
  const want = sourceHash(appDir), stamp = join(appDir, 'dist', BUILT_FROM)
  unlinkLinkedPackages(appDir)
  for (const step of [['ci', '--include=dev', '--no-audit', '--no-fund', '--no-update-notifier', '--loglevel=error'], ['run', 'build', '--silent']]) {
    if (!npm(step)) return { failed: `npm ${step.slice(0, 2).join(' ')} failed in ${appDir}` }
  }
  writeFileSync(stamp, want)
  return { ready: true }
}

export const runNpm = (appDir: string, env: Env, node = dirname(process.execPath)): RunNpm => args =>
  spawnSync('npm', args, { cwd: appDir, env: { ...env, PATH: coreEnv(appDir, env, node).PATH }, stdio: ['ignore', 2, 2] }).status === 0

const BUILD_WAIT_MS = 5 * 60_000, JUST_MADE_MS = 5_000
const CANNOT_LOCK = new Set(['EACCES', 'EPERM', 'EROFS'])
type Waiting = { everyMs?: number; waitMs?: number; waiting?: () => void }

const alive = (pid: number) => { try { process.kill(pid, 0); return true } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM' } }
const holderOf = (lock: string) => { try { return readFileSync(lock, 'utf8') } catch { return '' } }

function abandoned(lock: string): boolean {
  try {
    const age = Date.now() - statSync(lock).mtimeMs, pid = Number(holderOf(lock))
    return age > uptime() * 1000 || (pid > 0 ? !alive(pid) : age > JUST_MADE_MS)
  } catch { return false }
}

async function takeBuild(lock: string): Promise<boolean> {
  try {
    writeFileSync(lock, String(process.pid), { flag: 'wx', mode: 0o600 })
  } catch (e) {
    const { code = '' } = e as NodeJS.ErrnoException
    if (code !== 'EEXIST') throw e
    if (abandoned(lock)) rmSync(lock, { force: true })
    return false
  }
  await sleep(100)
  return holderOf(lock) === String(process.pid)
}

export async function buildAlone<T>(lock: string, build: () => T, { everyMs = 300, waitMs = BUILD_WAIT_MS, waiting }: Waiting = {}): Promise<T> {
  let said = false
  for (const until = Date.now() + waitMs; Date.now() < until; await sleep(everyMs)) {
    let mine: boolean
    try { mine = await takeBuild(lock) } catch (e) {
      if (CANNOT_LOCK.has((e as NodeJS.ErrnoException).code ?? '')) return build()
      throw e
    }
    if (mine) try { return build() } finally { rmSync(lock, { force: true }) }
    if (!said && existsSync(lock)) { said = true; waiting?.() }
  }
  throw new Error('another build of the app page did not end')
}
