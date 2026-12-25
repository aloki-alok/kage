import { createHash, type Hash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { unlinkLinkedPackages } from './hub-log.ts'
import { setTimeout as sleep } from 'node:timers/promises'
import { takeLock } from './hub-lock.ts'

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

export function ensureAppBuilt(appDir: string, npm: RunNpm): AppBuild {
  if (!existsSync(join(appDir, 'package.json'))) return { ready: true }
  const want = sourceHash(appDir), stamp = join(appDir, 'dist', BUILT_FROM)
  if (existsSync(stamp) && readFileSync(stamp, 'utf8') === want) return { ready: true }
  unlinkLinkedPackages(appDir)
  for (const step of [['ci', '--include=dev', '--no-audit', '--no-fund', '--no-update-notifier', '--loglevel=error'], ['run', 'build', '--silent']]) {
    if (!npm(step)) return { failed: `npm ${step.slice(0, 2).join(' ')} failed in ${appDir}` }
  }
  writeFileSync(stamp, want)
  return { ready: true }
}

const BUILD_WAIT_MS = 5 * 60_000
const CANNOT_LOCK = new Set(['EACCES', 'EPERM', 'EROFS'])

export async function buildAlone<T>(lock: string, build: () => T): Promise<T> {
  for (const until = Date.now() + BUILD_WAIT_MS; Date.now() < until; await sleep(300)) {
    const held = await takeLock(lock).catch((e: NodeJS.ErrnoException) => { if (CANNOT_LOCK.has(e.code ?? '')) return 'no lock here'; throw e })
    if (!held) continue
    try { return build() } finally { if (typeof held !== 'string') held.close() }
  }
  throw new Error('another build of the app page did not end')
}
