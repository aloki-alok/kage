import type { ThreadMetaTable } from '../core/thread-meta.ts'
import { readDb } from './sqlite.ts'

type SavedThread = { key: string; place: string; connector: string | null; lastSeen: number | null }

export const savedThreadsIn = (path: string): SavedThread[] => readDb(path, [], db =>
  db.prepare(`select s.key, coalesce(c.place, s.key) as place, c.connector, c.last_seen as lastSeen from sessions s
    left join conversations c using (key) order by c.last_seen desc nulls last`).all() as SavedThread[])

export const threadMetaIn = (path: string): ThreadMetaTable => readDb(path, {}, db => {
  const r = db.prepare("select value from state where name = 'thread-meta'").get() as { value: string } | undefined
  return r ? JSON.parse(r.value) as ThreadMetaTable : {}
})
