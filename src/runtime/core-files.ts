import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { fullDisk, older, Stuck, STUCK } from '../core/install-plan.ts'

type Manifest = [path: string, size: number, run?: number][]
export type Stage = 'copying' | 'copied' | 'checked' | 'named'
type Core = { bundle: string; support: string; path?: string; again?: boolean; at?: (stage: Stage) => void; say?: () => void }

const MANIFEST = '.core-manifest.json'
const NEEDED = ['package.json', 'hub.ts', 'service.sh', 'src/cli/app.ts', 'node_modules', 'node/bin/node']

export const currentLink = (support: string) => join(support, 'current')
const nodeOf = (bundle: string) => join(dirname(bundle), 'node')

function filesIn(root: string, under = ''): Manifest {
  return readdirSync(join(root, under)).sort().flatMap((name): Manifest => {
    const path = under ? `${under}/${name}` : name, info = lstatSync(join(root, path))
    if (info.isDirectory()) return filesIn(root, path)
    return path === MANIFEST ? [] : [info.isSymbolicLink() ? [path, -1] : [path, info.size, info.mode & 0o111]]
  })
}

function holds(dir: string, wanted: Manifest): boolean {
  return wanted.every(([path, size, run = 0]) => {
    const info = lstatSync(join(dir, path), { throwIfNoEntry: false })
    return info !== undefined && (size === -1 ? info.isSymbolicLink() : info.isFile() && info.size === size && (info.mode & run) === run)
  })
}

export function intact(dir: string): boolean {
  let wanted: unknown
  try { wanted = JSON.parse(readFileSync(join(dir, MANIFEST), 'utf8')) } catch { return false }
  return Array.isArray(wanted) && wanted.length > 0 && holds(dir, wanted as Manifest)
}

export function linkedVersion(support: string): string | undefined {
  const current = currentLink(support)
  if (!lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink()) return undefined
  const target = readlinkSync(current)
  return dirname(target) === 'versions' ? basename(target) : undefined
}

export function versionOf(dir: string): string {
  let said: unknown
  try { said = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) } catch { throw new Stuck(STUCK.incomplete) }
  const version = typeof said === 'object' && said !== null && 'version' in said ? said.version : undefined
  if (typeof version !== 'string' || !/^[0-9][\w.+-]*$/.test(version)) throw new Stuck(STUCK.incomplete)
  return version
}

function clone(from: string, to: string, path = process.env.PATH) {
  const flags = process.platform === 'darwin' ? ['-Rpc'] : ['-Rp', '--reflink=auto']
  const done = spawnSync('cp', [...flags, from, to], { encoding: 'utf8', stdio: ['ignore', 'ignore', 'pipe'], env: { PATH: path } })
  if (done.status !== 0) throw new Error(done.stderr || done.error?.message || 'cp failed')
}

function ready(stage: string) {
  const stamp = join(stage, 'node_modules', '.package-lock.json'), lock = join(stage, 'package-lock.json')
  const after = new Date(Math.max(Date.now(), existsSync(lock) ? statSync(lock).mtimeMs + 2000 : 0))
  if (existsSync(stamp)) utimesSync(stamp, after, after)
  const packages = join(stage, 'node_modules', '@anthropic-ai')
  for (const name of existsSync(packages) ? readdirSync(packages) : []) {
    const program = join(packages, name, 'claude')
    if (existsSync(program)) chmodSync(program, 0o755)
  }
}

function alive(pid: number) {
  try { process.kill(pid, 0); return true } catch (e) { return (e as NodeJS.ErrnoException).code !== 'ESRCH' }
}

function sweep(versions: string) {
  for (const name of readdirSync(versions)) {
    const left = /^\.(?:incoming|old|current)-(\d+)$/.exec(name)
    if (left && (Number(left[1]) === process.pid || !alive(Number(left[1])))) rmSync(join(versions, name), { recursive: true, force: true })
  }
}

function stageCopy(o: Core, stage: string) {
  const node = nodeOf(o.bundle)
  if (!NEEDED.every(p => existsSync(p.startsWith('node/') ? join(dirname(o.bundle), p) : join(o.bundle, p)))) throw new Stuck(STUCK.incomplete)
  const wanted: Manifest = [...filesIn(o.bundle), ...filesIn(node).map(([p, ...rest]): Manifest[number] => [`node/${p}`, ...rest])]
  mkdirSync(stage, { recursive: true, mode: 0o700 })
  clone(`${o.bundle}/.`, stage, o.path)
  o.at?.('copying')
  clone(node, join(stage, 'node'), o.path)
  o.at?.('copied')
  ready(stage)
  if (!holds(stage, wanted)) throw new Error('the copy is not whole')
  writeFileSync(join(stage, MANIFEST), JSON.stringify(wanted))
  o.at?.('checked')
}

function place(o: Core, versions: string, target: string) {
  const stage = join(versions, `.incoming-${process.pid}`), old = join(versions, `.old-${process.pid}`)
  try {
    stageCopy(o, stage)
    if (existsSync(target)) renameSync(target, old)
    try { renameSync(stage, target) } catch (e) { if (!intact(target)) throw e }
    o.at?.('named')
  } finally {
    rmSync(stage, { recursive: true, force: true })
    rmSync(old, { recursive: true, force: true })
  }
}

function link(support: string, version: string) {
  const current = currentLink(support), next = join(support, 'versions', `.current-${process.pid}`)
  rmSync(next, { force: true })
  symlinkSync(join('versions', version), next)
  if (lstatSync(current, { throwIfNoEntry: false })?.isDirectory()) rmSync(current, { recursive: true })
  renameSync(next, current)
}

function recordWaiting(support: string, installed: string, app: string) {
  const file = join(support, 'waiting-version.json')
  try {
    if (installed === app) return rmSync(file, { force: true })
    writeFileSync(`${file}.new`, JSON.stringify({ installed, app }), { mode: 0o600 })
    renameSync(`${file}.new`, file)
  } catch (e) { console.error(`kage: could not note the waiting version: ${String(e)}`) }
}

export function ensureCore(o: Core): { dir: string; changed: boolean } {
  const current = currentLink(o.support), app = versionOf(o.bundle), versions = join(o.support, 'versions')
  try {
    if (!o.again && intact(current)) {
      recordWaiting(o.support, basename(realpathSync(current)), app)
      return { dir: current, changed: false }
    }
    if (older(app, linkedVersion(o.support))) throw new Stuck(STUCK.newest)
    o.say?.()
    mkdirSync(versions, { recursive: true, mode: 0o700 })
    sweep(versions)
    const target = join(versions, app)
    if (o.again || !intact(target)) place(o, versions, target)
    link(o.support, app)
    recordWaiting(o.support, app, app)
    return { dir: current, changed: true }
  } catch (e) {
    if (e instanceof Stuck) throw e
    throw new Stuck(fullDisk(String(e)) ? STUCK.full : STUCK.copy, { cause: e })
  }
}
