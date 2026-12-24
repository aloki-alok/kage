import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { serviceFile, type ServiceFile } from '../core/install-plan.ts'
import { ownerOf, type Owner } from '../core/ownership.ts'
import { files, hubFiles, readSettings } from './config-files.ts'
import { currentLink, intact, linkedVersion } from './core-files.ts'
import { bundledNode, serviceRun, type Env } from './service-run.ts'

export type Computer = { bundle: string; support: string; envFile: string; env: Env; chosen?: boolean; answers: () => Promise<boolean> }
export type Installed = ServiceFile & { name: string; path: string; ours: boolean; readable: boolean; whole: boolean }

export const firstInstall = (support: string) => join(support, 'first-install')

export function settingsReadable(envFile: string): boolean {
  const f = files(envFile)
  if (!existsSync(f.config) && !existsSync(f.legacy)) return true
  try { readSettings(envFile); return true } catch { return false }
}

function textOf(path: string) {
  try { return readFileSync(path, 'utf8') } catch { return undefined }
}

function gone(path: string) {
  try { statSync(path) } catch (e) { return ['ENOENT', 'ENOTDIR'].includes((e as NodeJS.ErrnoException).code ?? '') }
  return false
}

export const orphaned = (s: Installed) => !s.ours && s.hub !== undefined && gone(s.hub)

export function serviceFiles(support: string, env: Env): Installed[] {
  const places: [string, RegExp, string][] = [
    [join(env.HOME ?? '', 'Library', 'LaunchAgents'), /^dev\.kage\.hub\.(.+)\.plist$/, '</plist>'],
    [join(env.XDG_CONFIG_HOME || join(env.HOME ?? '', '.config'), 'systemd', 'user'), /^kage-(.+)\.service$/, '[Install]'],
  ]
  return places.flatMap(([dir, shape, end]) => (existsSync(dir) ? readdirSync(dir) : []).flatMap(file => {
    const name = shape.exec(file)?.[1]
    if (name === undefined) return []
    const path = join(dir, file), text = textOf(path), said = serviceFile(text ?? '')
    return [{ ...said, name, path, readable: text !== undefined, whole: said.text.includes(end), ours: said.text.includes(`${support}/`) }]
  }))
}

function serviceName(o: Computer): string | undefined {
  if (!settingsReadable(o.envFile)) return undefined
  const current = currentLink(o.support), whole = intact(current)
  return serviceRun(whole ? current : o.bundle, 'name', o.env, undefined, whole ? undefined : bundledNode(o.bundle)).stdout?.trim() || undefined
}

function claimed(o: Computer, services: Installed[], signOfOurs: boolean): Installed[] {
  const damaged = (s: Installed) => !s.ours && s.readable && !s.whole && s.hub === undefined
  if (!signOfOurs || !services.some(damaged)) return services
  const name = serviceName(o)
  return services.map(s => damaged(s) && (name === undefined || s.name === name) ? { ...s, ours: true } : s)
}

const checkoutAt = (env: Env) => [env.KAGE_HOME, env.HOME && join(env.HOME, 'kage')]
  .some(root => !!root && existsSync(join(root, 'src', 'cli', 'app.ts')) && existsSync(join(root, 'node_modules')))

function hasSettings(envFile: string) {
  const f = files(envFile)
  return [f.config, f.legacy, hubFiles(f.dir).db, join(f.dir, 'threads.json')].some(path => existsSync(path))
}

export async function whose(o: Computer): Promise<{ owner: Owner; services: Installed[]; checkout: boolean }> {
  const current = linkedVersion(o.support) !== undefined, record = existsSync(firstInstall(o.support))
  const services = claimed(o, serviceFiles(o.support, o.env), current || record), checkout = checkoutAt(o.env)
  const hub = !await o.answers() ? 'none' : services.some(s => s.ours) ? 'ours' : 'other'
  const owner = ownerOf({
    checkout, foreignService: services.some(s => !s.ours && !orphaned(s)), orphanService: services.some(orphaned), hub,
    current, record, settings: hasSettings(o.envFile), chosen: o.chosen === true,
  })
  return { owner, services, checkout }
}
