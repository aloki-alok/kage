import { statSync } from 'node:fs'
import { contextTokens, rotateCarry, rotateDue } from '../core/thread-rotate.ts'
import { sentTexts } from '../core/transcript.ts'
import type { Task } from '../core/task.ts'
import { newLines } from './transcript-tail.ts'
import type { Saved } from './store.ts'

const TAIL_BYTES = 1_000_000

type RotatorOptions = {
  project: string
  state: Saved
  limit: () => number
  compactionLimit?: () => number
  carry: () => { count: number; chars: number }
  idOf: (key: string) => string | undefined
  hasTranscript: (id: string) => boolean
  ready: (key: string) => 'ready' | 'busy' | 'blocked'
  pendingApproval?: (key: string) => boolean
  reset: (key: string) => void
  event?: (key: string, kind: 'compaction' | 'session.rotate', detail: string, id: string) => void
}

type Compactions = { id: string; count: number; last: string }
const countKey = (key: string) => `sessionCompactions:${key}`

function compactions(state: Saved, key: string, id: string): Compactions {
  const row = state.load(countKey(key)) as Partial<Compactions> | null
  return row?.id === id && typeof row.last === 'string' && Number.isSafeInteger(row.count) && row.count! >= 0
    ? row as Compactions : { id, count: 0, last: '' }
}

function tailOf(file: string): string[] {
  let size = 0
  try { size = statSync(file).size } catch { return [] }
  return newLines(file, Math.max(0, size - TAIL_BYTES)).lines
}

export function threadRotator(o: RotatorOptions) {
  const transcript = (id: string) => `${o.project}/${id}.jsonl`
  const withCarry = (task: Task, oldId: string, lines: string[]): Task => {
    const { count, chars } = o.carry()
    return { ...task, content: `${rotateCarry(sentTexts(lines), count, chars, transcript(oldId))}\n${task.content}` }
  }
  const rotating = (key: string, id: string, lines: string[]) => {
    if (o.ready(key) !== 'ready' || o.pendingApproval?.(key)) return undefined
    if (rotateDue(key, contextTokens(lines), o.limit())) return 'tokens'
    if (rotateDue(key, compactions(o.state, key, id).count, o.compactionLimit?.() ?? 0)) return 'compactions'
    return undefined
  }
  return {
    compacted(key: string, id: string, uuid: string) {
      if (o.idOf(key) !== id) return
      const before = compactions(o.state, key, id)
      if (before.last === uuid) return
      const count = before.count + 1
      o.state.save(countKey(key), { id, count, last: uuid })
      o.event?.(key, 'compaction', `count=${count}`, id)
    },
    sessionOf(key: string) {
      const id = o.idOf(key)
      if (!id) return undefined
      return { id, resumable: o.hasTranscript(id) && !rotating(key, id, tailOf(transcript(id))) }
    },
    before(key: string, task: Task): Task {
      if (task.keepSession) return task
      const id = o.idOf(key)
      if (task.deltaOf && task.deltaOf !== id) return withCarry(task, task.deltaOf, tailOf(transcript(task.deltaOf)))
      if (!id || task.deltaOf === id) return task
      const lines = tailOf(transcript(id))
      const reason = rotating(key, id, lines)
      if (!reason) return task
      o.reset(key)
      o.event?.(key, 'session.rotate', `reason=${reason} compactions=${compactions(o.state, key, id).count}`, id)
      return withCarry(task, id, lines)
    },
  }
}
