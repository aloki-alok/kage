import { DatabaseSync } from 'node:sqlite'

type SavedThread = { key: string; place: string; connector: string | null; lastSeen: number | null }

export function savedThreadsIn(path: string): SavedThread[] {
  try {
    const db = new DatabaseSync(path, { readOnly: true, timeout: 5000 })
    try {
      return db.prepare(`select s.key, coalesce(c.place, s.key) as place, c.connector, c.last_seen as lastSeen from sessions s
        left join conversations c using (key) order by c.last_seen desc nulls last`).all() as SavedThread[]
    } finally { db.close() }
  } catch { return [] }
}
