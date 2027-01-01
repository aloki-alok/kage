import { statSync } from 'node:fs'
import { whoOf } from '../core/events.ts'
import { repliesIn, stepTime, userLineWith } from '../core/transcript.ts'
import { openReadOnly } from '../runtime/sqlite.ts'
import { newLines } from '../runtime/transcript-tail.ts'
import { DB, TRANSCRIPTS } from './home.ts'

type Turn = { key: string; place: string; opening: string; span: string; timeoutMs: number }
const sizeOf = (file: string) => { try { return statSync(file).size } catch { return 0 } }

export function repliesFrom() {
  const db = openReadOnly(DB)
  const fileOf = (key: string) => { const r = db.prepare('select claude_id from sessions where key = ?').get(key) as { claude_id?: string } | undefined; return r?.claude_id ? `${TRANSCRIPTS}/${r.claude_id}.jsonl` : '' }
  const startId = Number((db.prepare('select coalesce(max(id), 0) n from events').get() as { n: number }).n)
  const read = new Map<string, number>()
  const endOf = (key: string, since: string) => db.prepare("select transcript from events where id > ? and kind = 'run.end' and who = ? and at >= ? order by id limit 1").get(startId, whoOf(key), since) as { transcript: string } | undefined

  function added(file: string) {
    if (!file) return []
    const { lines, offset } = newLines(file, read.get(file) ?? 0)
    read.set(file, offset)
    return lines
  }

  return {
    skipWritten(key: string) { const file = fileOf(key); if (file) read.set(file, sizeOf(file)) },
    async print({ key, place, opening, span, timeoutMs }: Turn) {
      let readAt: string | undefined
      const repliesSince = (raw: string) => {
        if (readAt) return repliesIn(raw)
        if (userLineWith(raw, opening)) readAt = new Date(stepTime(raw) ?? Date.now()).toISOString()
        return []
      }
      function step(): boolean {
        const ended = readAt ? endOf(key, readAt) : undefined
        const files = new Set([fileOf(key), ...ended?.transcript ? [ended.transcript] : []])
        for (const reply of [...files].flatMap(added).flatMap(repliesSince)) {
          console.log(reply.text)
          if (reply.asksOwner) { console.error(`${place} waits on your answer: ${reply.asksOwner}\nAnswer with kage thread send ${key} <text>.`); return true }
        }
        return Boolean(ended)
      }
      const deadline = Date.now() + timeoutMs
      while (!step()) {
        if (Date.now() > deadline) { console.error(`No end of the turn within ${span}. It goes on: follow it with kage thread follow ${key}.`); process.exit(1) }
        await new Promise(res => setTimeout(res, 500))
      }
    },
  }
}
