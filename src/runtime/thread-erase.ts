import type { DatabaseSync } from 'node:sqlite'

export function erasureOf(db: DatabaseSync) {
  return {
  eraseThread(key: string): string[] {
    const lanes = `${key.replace(/[\\%_]/g, '\\$&')}#%`
    const own = 'key = ? or key like ? escape \'\\\''
    const ids = (db.prepare(`select claude_id from sessions where ${own}`).all(key, lanes) as { claude_id: string }[]).map(r => r.claude_id)
    db.exec('begin')
    try {
      for (const table of ['sessions', 'conversations', 'schedules', 'trust', 'relay_allow']) db.prepare(`delete from ${table} where ${own}`).run(key, lanes)
      db.exec('commit')
    } catch (e) { db.exec('rollback'); throw e }
    const kept = new Set((db.prepare('select claude_id from sessions').all() as { claude_id: string }[]).map(r => r.claude_id))
    return [...new Set(ids)].filter(id => !kept.has(id))
  },
  }
}
