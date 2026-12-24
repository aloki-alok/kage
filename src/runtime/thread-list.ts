import type { DatabaseSync } from 'node:sqlite'
import type { ThreadMetaTable } from '../core/thread-meta.ts'
import { readDb } from './sqlite.ts'

type SavedThread = { key: string; place: string; connector: string | null; lastSeen: number | null; topic: string | null }

export const savedThreadsIn = (path: string): SavedThread[] => readDb(path, [], db => {
  const cols = new Set((db.prepare('pragma table_info(conversations)').all() as { name: string }[]).map(c => c.name))
  const topic = cols.has('topic') ? ', c.topic' : ', null as topic'
  return db.prepare(`select s.key, coalesce(c.place, s.key) as place, c.connector, c.last_seen as lastSeen${topic} from sessions s
    left join conversations c using (key) order by c.last_seen desc nulls last`).all() as SavedThread[]
})

export const threadMetaIn = (path: string): ThreadMetaTable => readDb(path, {}, db => {
  const r = db.prepare("select value from state where name = 'thread-meta'").get() as { value: string } | undefined
  return r ? JSON.parse(r.value) as ThreadMetaTable : {}
})

export function threadStore(db: DatabaseSync) {
  return {
    sessionThreads: (chat: string, most: number): string[] => (db.prepare(`select c.thread from conversations c join sessions s using (key)
      where c.connector = 'slack' and c.chat = ? and c.key = c.chat || ':' || c.thread order by c.last_seen desc limit ?`).all(chat, most) as { thread: string }[]).map(r => r.thread),
    topic(key: string) {
      const r = db.prepare('select topic from conversations where key = ?').get(key) as { topic: string | null } | undefined
      return r?.topic ?? undefined
    },
    setTopic(key: string, topic: string) {
      db.prepare("update conversations set topic = ? where key = ? and (topic is null or topic = '')").run(topic, key)
    },
  }
}
