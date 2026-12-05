import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

type RunNpm = (args: string[]) => boolean
type AppBuild = { ready: true } | { failed: string }

const NOT_SOURCE = new Set(['node_modules', 'dist'])
const BUILT_FROM = '.built-from'
const BUNDLED_FROM_OUTSIDE = join('..', 'src', 'core', 'app-contract.ts')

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
  hash.update(BUNDLED_FROM_OUTSIDE).update('\0').update(readFileSync(join(appDir, BUNDLED_FROM_OUTSIDE)))
  return hash.digest('hex')
}

export function ensureAppBuilt(appDir: string, npm: RunNpm): AppBuild {
  if (!existsSync(join(appDir, 'package.json'))) return { ready: true }
  const want = sourceHash(appDir), stamp = join(appDir, 'dist', BUILT_FROM)
  if (existsSync(stamp) && readFileSync(stamp, 'utf8') === want) return { ready: true }
  for (const step of [['ci', '--include=dev', '--no-audit', '--no-fund', '--no-update-notifier', '--loglevel=error'], ['run', 'build', '--silent']]) {
    if (!npm(step)) return { failed: `npm ${step.slice(0, 2).join(' ')} failed in ${appDir}` }
  }
  writeFileSync(stamp, want)
  return { ready: true }
}
