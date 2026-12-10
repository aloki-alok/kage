import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { filesFolderName, parseSessionKey } from '../core/conversations.ts'
import { changeThreadMeta, isThreadVerb, threadOf, type ThreadMetaTable } from '../core/thread-meta.ts'
import type { Store } from './store.ts'

const TABLE = 'thread-meta'
const OWN_KEYS = ['threadMarks']
const KEY_LISTS = ['closed-threads']

type Options = {
  store: Pick<Store, 'load' | 'save'>
  known: (key: string) => boolean
  end: (key: string) => void
  erase: (key: string) => void
  live: (key: string) => boolean
  kageletsAt: (key: string) => string[]
  ownerChat: () => string | undefined
  now?: () => number
}
export type ThreadAnswer = { text: string } | { refused: string }

export function eraseThread(o: { store: Pick<Store, 'load' | 'save' | 'eraseThread'>; project: string; files: string }, key: string) {
  const c = parseSessionKey(key)?.conversation
  if (c) rmSync(join(o.files, filesFolderName(c.chat, c.thread ?? '')), { recursive: true, force: true })
  for (const id of o.store.eraseThread(key)) rmSync(join(o.project, `${id}.jsonl`), { force: true })
  const ours = (k: string) => k === key || k.startsWith(`${key}#`)
  for (const name of OWN_KEYS) {
    const all = (o.store.load(name) ?? {}) as Record<string, unknown>
    const kept = Object.fromEntries(Object.entries(all).filter(([k]) => !ours(k)))
    o.store.save(name, Object.keys(kept).length ? kept : undefined)
  }
  for (const name of KEY_LISTS) {
    const all = (o.store.load(name) ?? []) as string[]
    const kept = all.filter(k => !ours(k))
    o.store.save(name, kept.length ? kept : undefined)
  }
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
      if (m.action === 'archive') o.end(m.key)
      if (r.forget) o.erase(m.key)
      return { text: r.text }
    },
  }
}
