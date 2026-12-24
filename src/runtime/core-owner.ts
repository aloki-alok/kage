import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { serviceFile, type ServiceFile } from '../core/install-plan.ts'
import { ownerOf, type Owner } from '../core/ownership.ts'
import { files, hubFiles } from './config-files.ts'
import { linkedVersion } from './core-files.ts'

export type Env = Record<string, string | undefined>
export type Computer = { support: string; envFile: string; env: Env; chosen?: boolean; answers: () => Promise<boolean> }
export type Installed = ServiceFile & { name: string; path: string; ours: boolean }

export const firstInstall = (support: string) => join(support, 'first-install')

function textOf(path: string) {
  try { return readFileSync(path, 'utf8') } catch { return '' }
}

function gone(path: string) {
  try { statSync(path) } catch (e) { return ['ENOENT', 'ENOTDIR'].includes((e as NodeJS.ErrnoException).code ?? '') }
  return false
}

const orphaned = (s: Installed) => !s.ours && s.hub !== undefined && gone(s.hub)

export function serviceFiles(support: string, env: Env): Installed[] {
  const places: [string, RegExp][] = [
    [join(env.HOME ?? '', 'Library', 'LaunchAgents'), /^dev\.kage\.hub\.(.+)\.plist$/],
    [join(env.XDG_CONFIG_HOME || join(env.HOME ?? '', '.config'), 'systemd', 'user'), /^kage-(.+)\.service$/],
  ]
  return places.flatMap(([dir, shape]) => (existsSync(dir) ? readdirSync(dir) : []).flatMap(file => {
    const name = shape.exec(file)?.[1]
    if (name === undefined) return []
    const path = join(dir, file), said = serviceFile(textOf(path))
    return [{ ...said, name, path, ours: said.text.includes(`${support}/`) }]
  }))
}

const checkoutAt = (env: Env) => [env.KAGE_HOME, env.HOME && join(env.HOME, 'kage')]
  .some(root => !!root && existsSync(join(root, 'src', 'cli', 'app.ts')) && existsSync(join(root, 'node_modules')))

function hasSettings(envFile: string) {
  const f = files(envFile)
  return [f.config, f.legacy, hubFiles(f.dir).db, join(f.dir, 'threads.json')].some(path => existsSync(path))
}

export async function whose(o: Computer): Promise<{ owner: Owner; orphans: Installed[] }> {
  const services = serviceFiles(o.support, o.env)
  const hub = !await o.answers() ? 'none' : services.some(s => s.ours) ? 'ours' : 'other'
  const orphans = services.filter(orphaned)
  const owner = ownerOf({
    checkout: checkoutAt(o.env), foreignService: services.some(s => !s.ours && !orphaned(s)), orphanService: orphans.length > 0, hub,
    current: linkedVersion(o.support) !== undefined, record: existsSync(firstInstall(o.support)),
    settings: hasSettings(o.envFile), chosen: o.chosen === true,
  })
  return { owner, orphans }
}
