import { accessSync, constants, copyFileSync, existsSync, linkSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { brokenSettings, fullDisk, older, readOnlyPlace, STEPS, Stuck, STUCK, unreadableService } from '../core/install-plan.ts'
import { currentLink, ensureCore, intact, linkedVersion, versionOf } from './core-files.ts'
import { firstInstall, orphaned, serviceFiles, settingsReadable, whose, type Computer, type Installed } from './core-owner.ts'
import { serviceRun, type Env } from './service-run.ts'
import { oneAtATime } from './open-lock.ts'
import { files, NEW_INSTALL } from './config-files.ts'

export type Prepare = Computer & { waitMs: number; locked: () => Promise<boolean>; say: (step: string) => void }
type Prepared = { kind: 'terminal'; ifStuck?: string } | { kind: 'core'; dir: string }

const writable = (dir: string) => { try { accessSync(dir, constants.W_OK); return true } catch (e) { return (e as NodeJS.ErrnoException).code !== 'EROFS' } }

function firstSettings(envFile: string) {
  const f = files(envFile)
  if (existsSync(f.config) || existsSync(f.legacy)) return
  mkdirSync(f.dir, { recursive: true, mode: 0o700 })
  const fresh = `${f.config}.${process.pid}.new`
  rmSync(fresh, { force: true })
  writeFileSync(fresh, `${JSON.stringify(NEW_INSTALL, null, 2)}\n`, { mode: 0o600, flag: 'wx' })
  try { linkSync(fresh, f.config) } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e } finally { rmSync(fresh) }
}

function service(dir: string, command: string, env: Env, name?: string): string {
  const done = serviceRun(dir, command, env, name)
  if (done.status !== 0) throw new Stuck(fullDisk(done.stderr ?? '') ? STUCK.full : STUCK.service, { cause: done.stderr || done.error?.message })
  return done.stdout.trim()
}

function settledService(o: Prepare, dir: string): boolean {
  const wanted = service(dir, 'name', o.env), hub = join(currentLink(o.support), 'hub.ts')
  const ours = serviceFiles(o.support, o.env).filter(s => s.ours)
  for (const old of ours) if (old.name !== wanted) service(dir, 'off', o.env, old.name)
  return ours.some(s => s.name === wanted && s.whole && s.hub === hub && s.node !== undefined && existsSync(s.node))
}

async function answered(o: Prepare, otherwise: string = STUCK.silent) {
  for (const until = Date.now() + o.waitMs; ; await sleep(200)) {
    if (await o.answers()) return
    if (Date.now() >= until) throw new Stuck(otherwise)
  }
}

async function lockedUp(o: Prepare): Promise<boolean> {
  if (!await o.locked()) return false
  const ours = serviceFiles(o.support, o.env).find(s => s.ours), dir = currentLink(o.support)
  const running = ours !== undefined && serviceRun(dir, 'running', o.env, ours.name).status === 0
  try {
    await answered(o, STUCK.other)
  } catch (e) {
    if (!running) throw e
    service(dir, 'restart', o.env, ours.name)
    await answered(o, STUCK.hung)
  }
  return true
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
  const set = settledService(o, dir)
  service(dir, set && !changed ? 'start' : 'on', o.env)
  if (up) service(dir, 'restart', o.env)
  await answered(o)
}

async function ourCore(o: Prepare, orphans: Installed[]): Promise<Prepared> {
  const up = await o.answers() || await lockedUp(o)
  const newer = () => older(versionOf(o.bundle), linkedVersion(o.support))
  if (!up && !settingsReadable(o.envFile)) throw new Stuck(newer() ? STUCK.newest : brokenSettings(files(o.envFile).dir))
  if (up && !intact(currentLink(o.support)) && !newer()) return { kind: 'terminal' }
  mkdirSync(o.support, { recursive: true, mode: 0o700 })
  writeFileSync(firstInstall(o.support), '', { mode: 0o600 })
  const core = { bundle: o.bundle, support: o.support, path: o.env.PATH, say: () => o.say(STEPS.place) }
  const { dir, changed } = ensureCore(core)
  if (orphans.length) {
    if (await o.answers() || (await whose(o)).owner === 'theirs') return { kind: 'terminal' }
    retire(o, dir, orphans)
  }
  if ((up || await lockedUp(o)) && !changed) return { kind: 'core', dir }
  try {
    await bringUp(o, dir, changed, up)
  } catch (e) {
    if (!(e instanceof Stuck) || await o.answers() || await o.locked()) throw e
    if (changed) throw e
    ensureCore({ ...core, again: true })
    await bringUp(o, dir, true, false)
  }
  return { kind: 'core', dir }
}

function theirsDown(services: Installed[], checkout: boolean): string {
  const closed = services.find(s => !s.ours && !s.readable)
  if (closed) return unreadableService(closed.path)
  return checkout ? STUCK.checkout : STUCK.elsewhere
}

export async function prepare(o: Prepare): Promise<Prepared> {
  return oneAtATime(o.support, String(o.chosen === true), async () => {
    const { owner, services, checkout } = await whose(o)
    if (owner === 'theirs') return { kind: 'terminal', ...!await o.answers() && { ifStuck: theirsDown(services, checkout) } }
    const orphans = services.filter(orphaned)
    if (owner === 'unclear') throw new Stuck(orphans.length ? STUCK.missing : STUCK.already)
    if (readOnlyPlace(o.bundle, writable)) throw new Stuck(STUCK.move)
    return ourCore(o, orphans)
  })
}
