import { spawnSync } from 'node:child_process'
import { accessSync, constants, existsSync, linkSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { readOnlyPlace, serviceFile, STEPS, Stuck, STUCK, type ServiceFile } from '../core/install-plan.ts'
import { currentLink, ensureCore } from './core-files.ts'
import { files } from './config-files.ts'

export type Env = Record<string, string | undefined>
export type Prepare = { bundle: string; support: string; envFile: string; env: Env; waitMs: number; answers: () => Promise<boolean>; say: (step: string) => void }
type Prepared = { kind: 'terminal' } | { kind: 'core'; dir: string }

const PASSED = ['HOME', 'USER', 'LANG', 'TMPDIR', 'SSH_AUTH_SOCK', 'XDG_CONFIG_HOME', 'XDG_RUNTIME_DIR', 'CLAUDE_CONFIG_DIR', 'KAGE_ENV']

export function coreEnv(dir: string, env: Env): Record<string, string> {
  const path = [join(dir, 'node', 'bin'), ...(env.PATH ?? '/usr/bin:/bin:/usr/sbin:/sbin').split(':'), `${env.HOME}/.local/bin`, '/opt/homebrew/bin', '/usr/local/bin']
  return { ...Object.fromEntries(PASSED.flatMap(k => (env[k] ? [[k, env[k]]] : []))), PATH: [...new Set(path)].join(':') }
}

function serviceFiles(env: Env): ServiceFile[] {
  const places: [string, RegExp][] = [
    [join(env.HOME ?? '', 'Library', 'LaunchAgents'), /^dev\.kage\.hub\..+\.plist$/],
    [join(env.XDG_CONFIG_HOME || join(env.HOME ?? '', '.config'), 'systemd', 'user'), /^kage-.+\.service$/],
  ]
  return places.flatMap(([dir, name]) => (existsSync(dir) ? readdirSync(dir) : []).filter(f => name.test(f)).map(f => serviceFile(readFileSync(join(dir, f), 'utf8'))))
}

const checkoutAt = (env: Env) => [env.KAGE_HOME, env.HOME && join(env.HOME, 'kage')]
  .some(root => !!root && existsSync(join(root, 'src', 'cli', 'app.ts')) && existsSync(join(root, 'node_modules')))

async function terminalInstall(o: Prepare): Promise<boolean> {
  if (checkoutAt(o.env)) return true
  const foreign = serviceFiles(o.env).filter(s => !s.text.includes(o.support))
  if (foreign.some(s => s.hub === undefined || existsSync(s.hub))) return true
  return !existsSync(join(o.support, 'versions')) && o.answers()
}

const writable = (dir: string) => { try { accessSync(dir, constants.W_OK); return true } catch (e) { return (e as NodeJS.ErrnoException).code !== 'EROFS' } }

function firstSettings(envFile: string) {
  const f = files(envFile)
  if (existsSync(f.config) || existsSync(f.legacy)) return
  mkdirSync(f.dir, { recursive: true, mode: 0o700 })
  const fresh = `${f.config}.${process.pid}.new`
  rmSync(fresh, { force: true })
  writeFileSync(fresh, `${JSON.stringify({ version: 1 }, null, 2)}\n`, { mode: 0o600, flag: 'wx' })
  try { linkSync(fresh, f.config) } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e } finally { rmSync(fresh) }
}

const runsFrom = (support: string, env: Env) => {
  const hub = join(currentLink(support), 'hub.ts')
  return serviceFiles(env).some(s => s.hub === hub && s.node !== undefined && existsSync(s.node))
}

function service(dir: string, command: string, env: Env) {
  const done = spawnSync(join(dir, 'service.sh'), [command], { env: coreEnv(dir, env), encoding: 'utf8', timeout: 60_000 })
  if (done.status !== 0) throw new Stuck(STUCK.service, { cause: done.stderr || done.error?.message })
}

async function answered(o: Prepare) {
  for (const until = Date.now() + o.waitMs; ; await sleep(200)) {
    if (await o.answers()) return
    if (Date.now() >= until) throw new Stuck(STUCK.silent)
  }
}

export async function prepare(o: Prepare): Promise<Prepared> {
  if (await terminalInstall(o)) return { kind: 'terminal' }
  if (readOnlyPlace(o.bundle, writable)) throw new Stuck(STUCK.move)
  const { dir, changed } = ensureCore({ bundle: o.bundle, support: o.support, path: o.env.PATH, say: () => o.say(STEPS.place) })
  const up = await o.answers()
  if (up && !changed) return { kind: 'core', dir }
  o.say(STEPS.start)
  firstSettings(o.envFile)
  const set = !changed && runsFrom(o.support, o.env)
  service(dir, set ? 'start' : 'on', o.env)
  if (up) service(dir, 'restart', o.env)
  await answered(o)
  return { kind: 'core', dir }
}
