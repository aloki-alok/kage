import { spawnSync } from 'node:child_process'
import { accessSync, constants, copyFileSync, existsSync, linkSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { older, readOnlyPlace, STEPS, Stuck, STUCK } from '../core/install-plan.ts'
import { currentLink, ensureCore, intact, linkedVersion, versionOf } from './core-files.ts'
import { firstInstall, serviceFiles, whose, type Computer, type Env, type Installed } from './core-owner.ts'
import { oneAtATime } from './open-lock.ts'
import { files } from './config-files.ts'

export type Prepare = Computer & { bundle: string; waitMs: number; locked: () => Promise<boolean>; say: (step: string) => void }
type Prepared = { kind: 'terminal' } | { kind: 'core'; dir: string }

const PASSED = ['HOME', 'USER', 'LANG', 'TMPDIR', 'SSH_AUTH_SOCK', 'XDG_CONFIG_HOME', 'XDG_RUNTIME_DIR', 'CLAUDE_CONFIG_DIR', 'KAGE_ENV']

export function coreEnv(dir: string, env: Env): Record<string, string> {
  const path = [join(dir, 'node', 'bin'), ...(env.PATH ?? '/usr/bin:/bin:/usr/sbin:/sbin').split(':'), `${env.HOME}/.local/bin`, '/opt/homebrew/bin', '/usr/local/bin']
  return { ...Object.fromEntries(PASSED.flatMap(k => (env[k] ? [[k, env[k]]] : []))), PATH: [...new Set(path)].join(':') }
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

function service(dir: string, command: string, env: Env, name?: string): string {
  const done = spawnSync(join(dir, 'service.sh'), [command], { env: { ...coreEnv(dir, env), ...name !== undefined && { KAGE_SERVICE_NAME: name } }, encoding: 'utf8', timeout: 60_000 })
  if (done.status !== 0) throw new Stuck(STUCK.service, { cause: done.stderr || done.error?.message })
  return done.stdout.trim()
}

function settledService(o: Prepare, dir: string): boolean {
  const wanted = service(dir, 'name', o.env), hub = join(currentLink(o.support), 'hub.ts')
  const ours = serviceFiles(o.support, o.env).filter(s => s.ours)
  for (const old of ours) if (old.name !== wanted) service(dir, 'off', o.env, old.name)
  return ours.some(s => s.name === wanted && s.hub === hub && s.node !== undefined && existsSync(s.node))
}

async function answered(o: Prepare, otherwise: string = STUCK.silent) {
  for (const until = Date.now() + o.waitMs; ; await sleep(200)) {
    if (await o.answers()) return
    if (Date.now() >= until) throw new Stuck(otherwise)
  }
}

function retire(o: Prepare, dir: string, orphans: Installed[]) {
  const keep = join(o.support, 'replaced-services')
  mkdirSync(keep, { recursive: true, mode: 0o700 })
  for (const old of orphans) {
    copyFileSync(old.path, join(keep, `${Date.now()}-${basename(old.path)}`), constants.COPYFILE_EXCL)
    service(dir, 'off', o.env, old.name)
  }
}

async function bringUp(o: Prepare, dir: string, changed: boolean, up: boolean) {
  o.say(STEPS.start)
  firstSettings(o.envFile)
  if (!up && await o.locked()) return answered(o, STUCK.running)
  const set = settledService(o, dir)
  service(dir, set && !changed ? 'start' : 'on', o.env)
  if (up) service(dir, 'restart', o.env)
  await answered(o)
}

async function ourCore(o: Prepare, orphans: Installed[]): Promise<Prepared> {
  const up = await o.answers()
  const newer = () => older(versionOf(o.bundle), linkedVersion(o.support))
  if (up && !intact(currentLink(o.support)) && !newer()) return { kind: 'terminal' }
  mkdirSync(o.support, { recursive: true, mode: 0o700 })
  writeFileSync(firstInstall(o.support), '', { mode: 0o600 })
  const core = { bundle: o.bundle, support: o.support, path: o.env.PATH, say: () => o.say(STEPS.place) }
  const { dir, changed } = ensureCore(core)
  if (orphans.length) {
    if (await o.answers() || (await whose(o)).owner === 'theirs') return { kind: 'terminal' }
    retire(o, dir, orphans)
  }
  if (up && !changed) return { kind: 'core', dir }
  try {
    await bringUp(o, dir, changed, up)
  } catch (e) {
    const final = changed || !(e instanceof Stuck) || await o.answers() || await o.locked() || newer()
    if (final) throw e
    ensureCore({ ...core, again: true })
    await bringUp(o, dir, true, false)
  }
  return { kind: 'core', dir }
}

export async function prepare(o: Prepare): Promise<Prepared> {
  return oneAtATime(o.support, async () => {
    const { owner, orphans } = await whose(o)
    if (owner === 'theirs') return { kind: 'terminal' }
    if (owner === 'unclear') throw new Stuck(orphans.length ? STUCK.missing : STUCK.already)
    if (readOnlyPlace(o.bundle, writable)) throw new Stuck(STUCK.move)
    return ourCore(o, orphans)
  })
}
