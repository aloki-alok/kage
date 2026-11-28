import { DatabaseSync } from 'node:sqlite'

export function savedThreadsIn(path: string) {
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    return db.prepare(`select s.key, coalesce(c.place, s.key) as place, c.connector, c.last_seen as lastSeen from sessions s
      left join conversations c using (key) order by c.last_seen desc nulls last`).all() as { key: string; place: string; connector: string | null; lastSeen: number | null }[]
  } finally {
    db.close()
  }
}
