import { closeSync, fstatSync, openSync, readSync } from 'node:fs'
import { topicOf } from '../core/board.ts'
import { chatEntries } from '../core/chat.ts'

export function topicReader(project: string) {
  const topics = new Map<string, { topic?: string; at: number }>()
  function firstAsk(id: string, hide: (s: string) => string): string | undefined {
    let fd: number | undefined
    try {
      fd = openSync(`${project}/${id}.jsonl`, 'r')
      const buf = Buffer.alloc(65_536), head = buf.subarray(0, readSync(fd, buf, 0, buf.length, 0)).toString('utf8')
      const line = head.split('\n').find(l => l.includes('"type":"user"') && !l.includes('"isCompactSummary":true'))
      const c = line && (JSON.parse(line) as { message?: { content?: string | { type: string; text?: string }[] } }).message?.content
      return topicOf(hide(typeof c === 'string' ? c : c?.find(x => x.type === 'text')?.text ?? ''))
    } catch { return undefined } finally { if (fd !== undefined) closeSync(fd) }
  }
  return (id: string, now = Date.now(), hide: (s: string) => string = identity) => {
    const seen = topics.get(id)
    if (seen?.topic || (seen && now - seen.at < 10_000)) return seen.topic
    const topic = firstAsk(id, hide)
    topics.set(id, { topic, at: now })
    return topic
  }
}

const identity = (s: string) => s
const PREVIEW_MOST = 90
export function previewCut(line: string) {
  const kept = line.slice(0, PREVIEW_MOST)
  const half = /(?<![\w:]):[a-z0-9_+-]*$/.exec(kept)
  return half && /^[a-z0-9_+-]*:/.test(line.slice(PREVIEW_MOST)) ? kept.slice(0, half.index).trimEnd() : kept
}
const LOOK_MS = 100, NEXT_LOOK_MS = 500
function shareOf(now: () => number) {
  let from = -Infinity, last = -Infinity
  return () => {
    const at = now()
    if (at - last > NEXT_LOOK_MS) from = at
    last = at
    return at - from < LOOK_MS
  }
}

function tailReader<T>(project: string, maxBytes: number, pick: (entries: ReturnType<typeof chatEntries>) => T | undefined, mayRead = () => true) {
  const seen = new Map<string, { size: number; value?: T }>()
  return (id: string): T | undefined => {
    let fd: number | undefined
    try {
      fd = openSync(`${project}/${id}.jsonl`, 'r')
      const size = fstatSync(fd).size
      const hit = seen.get(id)
      if (hit && hit.size === size) return hit.value
      if (!mayRead()) return hit?.value
      const len = Math.min(size, maxBytes)
      const buf = Buffer.alloc(len)
      const tail = buf.subarray(0, readSync(fd, buf, 0, len, size - len)).toString('utf8')
      const value = pick(chatEntries(tail.split('\n').slice(1), identity))
      seen.set(id, { size, ...(value !== undefined && { value }) })
      return value
    } catch { return undefined } finally { if (fd !== undefined) closeSync(fd) }
  }
}

export function previewReader(project: string) {
  return tailReader(project, 65_536, entries => {
    const refused = new Set(entries.flatMap(e => e.kind === 'result' && e.failed ? [e.of] : []))
    const last = entries.findLast(e => e.kind === 'reply' && !refused.has(e.id ?? '') || e.kind === 'note')
    if (!last || !('text' in last)) return undefined
    const line = last.text.split('\n')[0]!.trim() && last.text.trimStart()
    const closing = entries.findLast(e => e.kind !== 'result')
    const replyAt = last.kind === 'reply' || last === closing ? last.at : 0
    return line ? { line, replyAt } : undefined
  })
}

export function failedReader(project: string, now = Date.now) {
  return tailReader(project, 1_048_576, entries => {
    let failed = false
    for (const e of entries) {
      if (e.kind === 'result' && e.failed) failed = true
      else if (e.kind === 'reply' || e.kind === 'note' || e.kind === 'asked') failed = false
    }
    return failed || undefined
  }, shareOf(now))
}
