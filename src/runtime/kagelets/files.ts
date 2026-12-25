import { lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { kageletRows, NAME, parseKagelet, setArchived, setPaused } from '../../core/kagelets/kagelet.ts'

export const kageletsDir = (dir: string) => `${dir}/kagelets`
export const jobPath = (dir: string, name: string) => `${dir}/${name}/job.md`

const stat = (p: string) => { try { return lstatSync(p) } catch { return undefined } }
const plainDir = (p: string) => { const s = stat(p); return !!s && s.isDirectory() && !s.isSymbolicLink() }
function ownFolder(dir: string, name: string, create = false) {
  if (!NAME.test(name)) return false
  if (create && !stat(`${dir}/${name}`)) { mkdirSync(dir, { recursive: true, mode: 0o700 }); mkdirSync(`${dir}/${name}`, { mode: 0o700 }) }
  return plainDir(`${dir}/${name}`)
}
export const folderFree = (dir: string, name: string) => { const s = stat(`${dir}/${name}`); return !s || (s.isDirectory() && !s.isSymbolicLink()) }
export const hasKagelet = (dir: string, name: string) => ownFolder(dir, name) && !!stat(jobPath(dir, name))?.isFile()

export function readKagelets(dir: string) {
  let names: string[] = []
  try { names = readdirSync(dir).filter(f => hasKagelet(dir, f)) } catch {}
  return names.flatMap(name => { try { return [{ name, text: readFileSync(jobPath(dir, name), 'utf8') }] } catch { return [] } })
}

export function kageletListRows(files: ReturnType<typeof readKagelets>, ledgers: { text(name: 'runs' | 'costs' | 'reports'): string }, now: number, archived = false, runningKeys?: ReadonlySet<string>) {
  const rows = kageletRows(files, { runs: ledgers.text('runs'), costs: ledgers.text('costs'), reports: ledgers.text('reports'), now, archived })
  return runningKeys ? rows.map(r => r.key && runningKeys.has(r.key) ? { ...r, running: true as const } : r) : rows
}

export function writeJob(dir: string, name: string, text: string) {
  if (!ownFolder(dir, name, true)) throw new Error(`${dir}/${name} is not a plain folder, so no kagelet is written there`)
  const file = jobPath(dir, name)
  rmSync(`${file}.new`, { force: true })
  writeFileSync(`${file}.new`, text, { mode: 0o600, flag: 'wx' })
  renameSync(`${file}.new`, file)
}

export const archivedLine = (dir: string, name: string) => hasKagelet(dir, name) && /^archived:/m.test(readFileSync(jobPath(dir, name), 'utf8')) ? `${name} is archived: restore it first.` : undefined

function onlyHanded(name: string, text: string) {
  const k = parseKagelet(name, text)
  return !('error' in k) && !k.cron && !k.after
}

export function pauseKagelet(dir: string, name: string, paused: boolean, now = Date.now()): string {
  if (!hasKagelet(dir, name)) return `There is no kagelet named "${name}".`
  if (!paused && archivedLine(dir, name)) return archivedLine(dir, name)!
  const text = readFileSync(jobPath(dir, name), 'utf8')
  const next = setPaused(text, paused, now)
  if (next === text) return `${name} is already ${paused ? 'paused' : 'running'}.`
  writeJob(dir, name, next)
  if (paused) return `${name} is paused within a minute. Its file stays; resume it to run it again.`
  return onlyHanded(name, next) ? `${name} takes work again within a minute.` : `${name} runs again within a minute, from its next scheduled time.`
}

export function archiveKagelet(dir: string, name: string, archived: boolean, now = Date.now()): string {
  if (!hasKagelet(dir, name)) return `There is no kagelet named "${name}".`
  const text = readFileSync(jobPath(dir, name), 'utf8')
  const next = setArchived(text, archived, now)
  if (next === text) return `${name} is already ${archived ? 'archived' : 'in the list'}.`
  writeJob(dir, name, next)
  return archived ? `${name} is archived and paused. Its file stays; restore it to bring it back.` : `${name} is back in the list, still paused. Resume it to run it again.`
}
