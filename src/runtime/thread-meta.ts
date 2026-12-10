import { changeThreadMeta, isThreadVerb, type ThreadMetaTable } from '../core/thread-meta.ts'
import type { Store } from './store.ts'

const TABLE = 'thread-meta'

type Options = { store: Pick<Store, 'load' | 'save'>; known: (key: string) => boolean; end: (key: string) => void; forget: (key: string) => void; now?: () => number }
export type ThreadAnswer = { text: string } | { refused: string }

export function threadMeta(o: Options) {
  const table = () => (o.store.load(TABLE) ?? {}) as ThreadMetaTable
  return {
    table,
    command(m: { key?: unknown; action?: unknown; title?: unknown }): ThreadAnswer {
      if (typeof m.key !== 'string' || !isThreadVerb(m.action)) return { refused: 'name a thread and one of rename, pin, unpin, mute, unmute, archive, restore or delete' }
      if (!o.known(m.key)) return { refused: `Kage has no thread ${m.key}` }
      const r = changeThreadMeta(table(), m.key, m.action, { ...typeof m.title === 'string' && { title: m.title }, now: (o.now ?? Date.now)() })
      if ('refused' in r) return r
      o.store.save(TABLE, Object.keys(r.table).length ? r.table : undefined)
      if (m.action === 'archive') o.end(m.key)
      if (r.forget) o.forget(m.key)
      return { text: r.text }
    },
  }
}
