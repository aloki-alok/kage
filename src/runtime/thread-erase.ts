import type { DatabaseSync } from 'node:sqlite'

const OWN = 'key = ? or substr(key, 1, ?) = ?'
const own = (key: string) => [key, key.length + 1, `${key}#`] as const

export function erasureOf(db: DatabaseSync) {
  return {
    threadSessions(key: string): { key: string; id: string }[] {
      return (db.prepare(`select key, claude_id as id from sessions where ${OWN}`).all(...own(key)) as { key: string; id: string }[])
    },
    eraseThread(key: string) {
      db.exec('begin')
      try {
        for (const table of ['sessions', 'conversations', 'schedules', 'trust', 'relay_allow']) db.prepare(`delete from ${table} where ${OWN}`).run(...own(key))
        db.exec('commit')
      } catch (e) { db.exec('rollback'); throw e }
    },
  }
}
