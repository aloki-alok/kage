import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { filesFolderName, parseSessionKey } from '../core/conversations.ts'
import { askState } from '../core/ledgers.ts'
import { changeThreadMeta, isThreadVerb, threadOf, type ThreadMetaTable } from '../core/thread-meta.ts'
import type { Ledgers } from './ledger.ts'
import type { Store } from './store.ts'

const TABLE = 'thread-meta'

type Options = {
  store: Pick<Store, 'load' | 'save'>
  ledgers: Pick<Ledgers, 'text' | 'add'>
  known: (key: string) => boolean
  end: (key: string) => void
  erase: (key: string) => void
  live: (key: string) => boolean
  kageletsAt: (key: string) => string[]
  ownerChat: () => string | undefined
  now?: () => number
}
export type ThreadAnswer = { text: string } | { refused: string }

type Erasable = Pick<Store, 'load' | 'save' | 'sessions' | 'threadSessions' | 'eraseThread'>

export function eraseThread(o: { store: Erasable; project: string; files: string }, key: string) {
  const ours = (k: string) => k === key || k.startsWith(`${key}#`)
  const mine = o.store.threadSessions(key)
  const others = Object.entries(o.store.sessions()).filter(([k]) => !ours(k))
  const used = new Set(others.map(([, id]) => id))
  for (const id of new Set(mine.map(s => s.id))) if (!used.has(id)) rmSync(join(o.project, `${id}.jsonl`), { force: true })
  const folderOf = (k: string) => { const c = parseSessionKey(k)?.conversation; return c && join(o.files, filesFolderName(c.chat, c.thread ?? '')) }
  const folder = folderOf(key)
  if (folder && !others.some(([k]) => folderOf(k) === folder)) rmSync(folder, { recursive: true, force: true })
  o.store.eraseThread(key)
  const marks = (o.store.load('threadMarks') ?? {}) as Record<string, unknown>
  const keptMarks = Object.fromEntries(Object.entries(marks).filter(([k]) => !ours(k)))
  o.store.save('threadMarks', Object.keys(keptMarks).length ? keptMarks : undefined)
  const closed = ((o.store.load('closed-threads') ?? []) as string[]).filter(k => !ours(k))
  o.store.save('closed-threads', closed.length ? closed : undefined)
  const meta = (o.store.load(TABLE) ?? {}) as ThreadMetaTable
  const keptMeta = Object.fromEntries(Object.entries(meta).filter(([k]) => !ours(k)))
  o.store.save(TABLE, Object.keys(keptMeta).length ? keptMeta : undefined)
}

function dropAsks(ledgers: Options['ledgers'], key: string) {
  const { open, handled } = askState(ledgers.text('waiting'))
  if ([...open, ...handled].some(i => i.thread === key)) ledgers.add('waiting', ['expired', key, '', ''])
}

export function threadMeta(o: Options) {
  const table = () => (o.store.load(TABLE) ?? {}) as ThreadMetaTable
  const save = (t: ThreadMetaTable) => o.store.save(TABLE, Object.keys(t).length ? t : undefined)
  const now = () => (o.now ?? Date.now)()
  return {
    table,
    reopen(key: string) {
      const thread = threadOf(key), meta = table()[thread]
      if (meta?.archived === undefined) return
      const { archived: _, ...rest } = meta
      const { [thread]: __, ...others } = table()
      save(Object.keys(rest).length ? { ...others, [thread]: rest } : others)
    },
    command(m: { key?: unknown; action?: unknown; title?: unknown }): ThreadAnswer {
      if (typeof m.key !== 'string' || !isThreadVerb(m.action)) return { refused: 'name a thread and one of rename, pin, unpin, mute, unmute, archive, restore or delete' }
      if (!o.known(m.key)) return { refused: `Kage has no thread ${m.key}` }
      const ownerChat = o.ownerChat()
      const r = changeThreadMeta(table(), m.key, m.action, { ...typeof m.title === 'string' && { title: m.title }, now: now(), ...ownerChat && { ownerChat } })
      if ('refused' in r) return r
      if (m.action === 'delete') {
        if (o.live(m.key)) return { refused: 'Archive it first, then delete it when it is quiet.' }
        const homed = o.kageletsAt(m.key)
        if (homed.length) return { refused: `kagelets post in this thread: ${homed.join(', ')}. Archive or remove them first.` }
      }
      save(r.table)
      if (m.action === 'archive') { dropAsks(o.ledgers, m.key); o.end(m.key) }
      if (r.forget) o.erase(m.key)
      return { text: r.text }
    },
  }
}
