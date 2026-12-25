import { contextTokens, rotateCarry, rotateDue } from '../core/thread-rotate.ts'
import { sentTexts } from '../core/transcript.ts'
import type { Task } from '../core/task.ts'
import { tailLines } from './transcript-tail.ts'

const TAIL_BYTES = 1_000_000

type RotatorOptions = {
  project: string
  limit: () => number
  carry: () => { count: number; chars: number }
  idOf: (key: string) => string | undefined
  hasTranscript: (id: string) => boolean
  ready: (key: string) => 'ready' | 'busy' | 'blocked'
  reset: (key: string) => void
}

export function threadRotator(o: RotatorOptions) {
  const transcript = (id: string) => `${o.project}/${id}.jsonl`
  const withCarry = (task: Task, oldId: string, lines: string[]): Task => {
    const { count, chars } = o.carry()
    return { ...task, past: oldId, content: `${rotateCarry(sentTexts(lines), count, chars, transcript(oldId))}\n${task.content}` }
  }
  const rotating = (key: string, lines: string[]) => o.ready(key) === 'ready' && rotateDue(key, contextTokens(lines), o.limit())
  return {
    sessionOf(key: string) {
      const id = o.idOf(key)
      if (!id) return undefined
      return { id, resumable: o.hasTranscript(id) && !rotating(key, tailLines(transcript(id), TAIL_BYTES)) }
    },
    before(key: string, task: Task): Task {
      const id = o.idOf(key)
      if (task.deltaOf && task.deltaOf !== id) return withCarry(task, task.deltaOf, tailLines(transcript(task.deltaOf), TAIL_BYTES))
      if (!id || task.deltaOf === id) return task
      const lines = tailLines(transcript(id), TAIL_BYTES)
      if (!rotating(key, lines)) return task
      o.reset(key)
      return withCarry(task, id, lines)
    },
  }
}
