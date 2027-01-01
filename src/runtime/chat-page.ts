import { createHash } from 'node:crypto'
import { closeSync, existsSync, mkdirSync, openSync, readSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { AppCard, ChatCursor, ChatEntry, FileFacts } from '../core/app-contract.ts'
import { chatEntries, maskSecrets } from '../core/chat.ts'
import { canAlwaysAllow } from '../core/kagelets/kagelet.ts'
import { approvalPreview, cardTitle } from '../core/preview.ts'
import { heldCommand } from '../core/held.ts'
import { appToken, linkToken, readToken } from './owner-key.ts'
import type { OwnerNote } from './owner-notes.ts'
import { linesBefore, newLines } from './transcript-tail.ts'
import { factsOf } from './file-facts.ts'

const TAIL = 1_000_000
const MOST = 32_000_000
const sizeOf = (file: string) => { try { return statSync(file).size } catch { return 0 } }
export type ChatPage = { entries: ChatEntry[]; next: number; from: number; prev?: string; files?: Record<string, FileFacts> }

const SESSION_ID = /^[\w-]{1,80}$/

export function predecessorOf(file: string, session: string): string | undefined {
  let fd: number | undefined
  try {
    fd = openSync(file, 'r')
    const buf = Buffer.alloc(65_536)
    const head = buf.subarray(0, readSync(fd, buf, 0, buf.length, 0)).toString('utf8')
    for (const line of head.split('\n')) {
      let text = ''
      try {
        const c = (JSON.parse(line) as { message?: { content?: string | { type: string; text?: string }[] } }).message?.content
        text = typeof c === 'string' ? c : c?.find(x => x.type === 'text')?.text ?? ''
      } catch { continue }
      const path = /transcript is (\S+\.jsonl):/.exec(text)?.[1]
      if (!path) continue
      const id = path.split('/').at(-1)!.slice(0, -'.jsonl'.length)
      if (id !== session && SESSION_ID.test(id) && existsSync(`${file.slice(0, -`${session}.jsonl`.length)}${id}.jsonl`)) return id
      return undefined
    }
    return undefined
  } catch { return undefined } finally { if (fd !== undefined) closeSync(fd) }
}
const SPAN = { span: TAIL, most: MOST }

type ShotSaver = (data: string, media: string) => string | undefined

const SHOT_TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' }
const SHOT_MOST = 11_000_000

function shotSaver(dir: string): ShotSaver {
  return (data, media) => {
    const ext = SHOT_TYPES[media]
    if (!ext || !data || data.length > SHOT_MOST) return undefined
    try {
      const name = `${createHash('sha256').update(data).digest('hex').slice(0, 16)}.${ext}`
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      const path = join(dir, name)
      if (!existsSync(path)) writeFileSync(path, Buffer.from(data, 'base64'), { mode: 0o600 })
      return `shots/${name}`
    } catch { return undefined }
  }
}

type ShotPart = { type?: string; source?: { type?: string; media_type?: string; data?: string } }

function blockShots(block: { type?: string; tool_use_id?: string; content?: unknown }, save: ShotSaver): string[] {
  if (block.type !== 'tool_result' || typeof block.tool_use_id !== 'string' || !Array.isArray(block.content)) return []
  const refs: string[] = []
  for (const part of block.content as ShotPart[]) {
    if (part.type !== 'image' || part.source?.type !== 'base64' || typeof part.source.data !== 'string' || typeof part.source.media_type !== 'string') continue
    const ref = save(part.source.data, part.source.media_type)
    if (ref) refs.push(ref)
  }
  return refs
}

function withShots(entries: ChatEntry[], lines: string[], save: ShotSaver | undefined): ChatEntry[] {
  if (!save) return entries
  const byTool = new Map<string, string[]>()
  for (const line of lines) {
    let parsed: { type?: unknown; message?: { content?: unknown } }
    try { parsed = JSON.parse(line) as typeof parsed } catch { continue }
    if (parsed.type !== 'user' || !Array.isArray(parsed.message?.content)) continue
    for (const block of parsed.message.content as { type?: string; tool_use_id?: string; content?: unknown }[]) {
      const refs = blockShots(block, save)
      if (refs.length && typeof block.tool_use_id === 'string') byTool.set(block.tool_use_id, [...byTool.get(block.tool_use_id) ?? [], ...refs])
    }
  }
  if (!byTool.size) return entries
  return entries.map(e => e.kind === 'result' && byTool.get(e.of)?.length ? { ...e, shots: byTool.get(e.of) } : e)
}

export function chatPage(file: string, after: number | undefined, mask: (s: string) => string, save?: ShotSaver): ChatPage {
  const size = sizeOf(file)
  if (after !== undefined && after <= size && size - after <= MOST) {
    const { lines, offset } = newLines(file, after)
    return { entries: withShots(chatEntries(lines, mask), lines, save), next: offset, from: after }
  }
  const w = linesBefore(file, size, SPAN)
  return { entries: withShots(chatEntries(w.lines, mask), w.lines, save), next: w.to, from: w.from }
}

export function earlierPage(file: string, before: number, mask: (s: string) => string, save?: ShotSaver): ChatPage {
  const w = linesBefore(file, Math.min(before, sizeOf(file)), SPAN)
  return { entries: withShots(chatEntries(w.lines, mask), w.lines, save), next: w.to, from: w.from }
}

const leaves = (v: unknown): string[] => typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(leaves) : []

type Masking = { ownerKey: string; secrets: object }

export const refsIn = (entries: readonly ChatEntry[]): string[] => entries.flatMap(e => {
  if (e.kind === 'asked') return (e.files ?? []).flatMap(f => (f.ref ? [f.ref] : []))
  if (e.kind === 'sent') return e.ref ? [e.ref] : []
  return e.kind === 'result' ? e.shots ?? [] : []
})
type Reader = Masking & { project: string; shots?: string; files?: string; idOf: (key: string) => string | undefined; keys: () => string[] }
const knownTo = (o: Masking, keys: string[]) => [...leaves(o.secrets), o.ownerKey, readToken(o.ownerKey), appToken(o.ownerKey), ...[...new Set(keys)].map(k => linkToken(o.ownerKey, k))]

export function chatReader(o: Reader) {
  return (key: string, at?: ChatCursor): { session: string } & ChatPage => {
    const wanted = at && 'tail' in at ? at.tail : at && 'before' in at ? at.session : undefined
    const session = wanted ?? o.idOf(key)
    if (!session || !SESSION_ID.test(session)) return { session: '', entries: [], next: 0, from: 0 }
    const known = knownTo(o, [key, ...o.keys()])
    const file = `${o.project}/${session}.jsonl`, mask = (s: string) => maskSecrets(s, known)
    const save = o.shots ? shotSaver(o.shots) : undefined
    const page = at && 'before' in at ? earlierPage(file, at.before, mask, save) : at && 'tail' in at ? chatPage(file, undefined, mask, save) : chatPage(file, at?.after, mask, save)
    const prev = page.from === 0 ? predecessorOf(file, session) : undefined
    const facts = o.files ? factsOf(o.files, refsIn(page.entries)) : {}
    return { session, ...page, ...(prev && { prev }), ...(Object.keys(facts).length && { files: facts }) }
  }
}

type OpenCard = Omit<AppCard, 'preview' | 'always' | 'title' | 'kind' | 'place'> & { input: Record<string, unknown> }

export function cardList(o: Masking & { open: () => OpenCard[]; placeOf?: (key: string) => string }) {
  return (): AppCard[] => {
    const open = o.open(), known = knownTo(o, open.map(c => c.key)), mask = (s: string) => maskSecrets(s, known)
    return open.map(({ input, ...c }) => {
      const kind = c.tool === 'Bash' ? heldCommand(String(input.command ?? '')) : undefined
      const place = o.placeOf?.(c.key)
      return { ...c, preview: mask(approvalPreview(c.tool, input)), always: c.tool === 'Bash' && c.key.includes('#side-kagelet-') && canAlwaysAllow(String(input.command ?? '')), title: cardTitle(c.tool, input, mask), ...kind && { kind }, ...place && { place: mask(place) } }
    })
  }
}

export function noteList(o: Masking & { list: () => OwnerNote[]; keys: () => string[] }) {
  return (): OwnerNote[] => {
    const known = knownTo(o, o.keys())
    return o.list().map(n => ({ at: n.at, text: maskSecrets(n.text, known), kind: n.kind, ...(n.reason && { reason: n.reason }) }))
  }
}

export const masker = (o: Masking, keys: string[], hide = maskSecrets) => {
  const known = knownTo(o, keys)
  return (s: string) => hide(s, known)
}

export function oncePerRun(build: () => (s: string) => string): (s: string) => string {
  let mask: ((s: string) => string) | undefined
  return s => {
    if (!mask) { mask = build(); queueMicrotask(() => { mask = undefined }) }
    return mask(s)
  }
}
