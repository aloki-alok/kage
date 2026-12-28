import { lstatSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { log } from './log.ts'
import { MAX_FILE_BYTES, downloadUrl, fileLines, planFiles, savedName, type Saved, type SlackFile } from '../core/slack-files.ts'

const DOWNLOADS_AT_ONCE = 3
const savedAs = new Map<string, string>()

type Options = { folder: string; token: string; fetch?: typeof fetch }

const nameOf = (f: SlackFile) => f.name || f.id || 'file'

function stampOf(path: string, f: SlackFile): string | undefined {
  const disk = lstatSync(path, { throwIfNoEntry: false })
  if (!disk?.isFile() || disk.size !== f.size) return undefined
  return [downloadUrl(f), f.updated, f.edit_timestamp, disk.size, disk.ino, disk.mtimeMs, disk.ctimeMs].join(' ')
}

async function saveOne(f: SlackFile, o: Options): Promise<Saved | undefined> {
  const listed = (path: string, size: number): Saved => ({ path, name: nameOf(f), type: f.mimetype || f.filetype || 'unknown', size })
  try {
    const path = `${o.folder}/${savedName(f)}`
    const stamp = stampOf(path, f)
    if (stamp && savedAs.get(path) === stamp) return listed(path, f.size!)
    const r = await (o.fetch ?? fetch)(downloadUrl(f), { headers: { Authorization: `Bearer ${o.token}` }, redirect: 'error', signal: AbortSignal.timeout(60_000) })
    const body = Buffer.from(await r.arrayBuffer())
    if (!r.ok || (r.headers.get('content-type')?.startsWith('text/html') && f.mimetype !== 'text/html') || body.length > MAX_FILE_BYTES) throw new Error(`status ${r.status}, ${body.length} bytes`)
    rmSync(path, { force: true })
    writeFileSync(path, body, { mode: 0o600, flag: 'wx' })
    savedAs.set(path, stampOf(path, f) ?? '')
    return listed(path, body.length)
  } catch (e) {
    log(`could not save Slack file ${f.id ?? ''}`, e instanceof Error ? e.message : e)
    return undefined
  }
}

export async function saveFiles(files: SlackFile[], o: Options): Promise<string> {
  const { fetch: plan, skipped } = planFiles(files)
  if (plan.length) mkdirSync(o.folder, { recursive: true, mode: 0o700 })
  const results: (Saved | undefined)[] = []
  let next = 0
  await Promise.all(Array.from({ length: DOWNLOADS_AT_ONCE }, async () => {
    while (next < plan.length) {
      const i = next++
      results[i] = await saveOne(plan[i]!, o)
    }
  }))
  const saved = results.filter(s => s !== undefined)
  plan.forEach((f, i) => { if (!results[i]) skipped.push(`${nameOf(f)} (download failed)`) })
  return fileLines(saved, skipped)
}
