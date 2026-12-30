import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { agentMayDecide, judgePrompt, lacksSomething, RECORD_CHARS, sentBack } from '../../core/ask-judge.ts'
import { tilde } from '../../core/config.ts'
import { whoOf } from '../../core/events.ts'
import { findSecret } from '../../core/outbound.ts'
import type { Task } from '../../core/task.ts'
import { claudeOnce, emptyRoom } from '../claude-once.ts'
import { log as logLine } from '../log.ts'
import type { Result, ToolContext } from '../kage-tools.ts'

const MODEL = 'sonnet'
const TIMEOUT_MS = 20_000

export type Judge = (p: { system: string; prompt: string }) => Promise<string>

export function askMemory() {
  const sentBackTo = new Set<string>()
  let tasks: string[] = [], chars = 0, heard = 0, whole = true
  return {
    heard(key: string, m: Task) {
      sentBackTo.delete(key)
      whole &&= !m.scheduled && m.past === undefined && !lacksSomething(m.content, !heard)
      heard++
      chars += m.content.length
      whole &&= chars <= RECORD_CHARS
      tasks = whole ? [...tasks, m.content] : []
    },
    resumed() { whole &&= heard > 0 },
    cardDenied() { whole = false },
    record: (more: number) => whole && chars + more <= RECORD_CHARS ? tasks : undefined,
    heardCount: () => heard,
    wasSentBack: (key: string) => sentBackTo.has(key),
    sentBack: (key: string) => void sentBackTo.add(key),
  }
}

export function policyFor(o: { dir: string; decidePolicy?: string | null }): string {
  try { return readFileSync(o.decidePolicy ? tilde(o.decidePolicy, homedir()) : join(o.dir, 'decide.md'), 'utf8').trim() } catch { return '' }
}

type Verdict = 'sent-back' | 'let-through' | 'failed' | 'skipped-unheld' | 'skipped-new' | 'asked-again'
type Ask = { key: string; text: string; waiting: string; kind?: string; reach?: string; stops_job?: string }

function alwaysTheOwners(c: ToolContext, a: Ask): boolean {
  if (c.o.kagelet || c.o.dreaming || a.kind || a.reach || a.stops_job) return true
  if (!c.ownerNow(a.key) || c.askers.get(a.key) || c.agents.get(a.key) || c.followed.task()) return true
  return Boolean(findSecret(`${a.waiting}\n${a.text}`))
}

export async function judgeAsk(c: ToolContext, a: Ask): Promise<Result | undefined> {
  if (alwaysTheOwners(c, a)) return undefined
  const policy = policyFor(c.o)
  if (!policy) return undefined
  const log = (detail: Verdict) => c.o.ledgers.event({ kind: 'decide', who: whoOf(a.key), trace: '', detail })
  const ask = `${a.waiting}\n${a.text}`, tasks = c.asks.record(ask.length), before = c.asks.heardCount()
  if (!tasks) { log('skipped-unheld'); return undefined }
  if (c.asks.wasSentBack(a.key)) { log('asked-again'); return undefined }
  const judge = c.o.judge ?? (p => claudeOnce({ ...p, model: MODEL, cwd: emptyRoom(c.o.dir), tools: '', timeoutMs: TIMEOUT_MS }))
  let answer: string
  try { answer = await judge(judgePrompt({ policy, tasks, ask })) } catch (e) {
    log('failed')
    logLine('the ask judge failed, so the ask went to the owner', e instanceof Error ? e.message : typeof e)
    return undefined
  }
  if (c.asks.heardCount() !== before) { log('skipped-new'); return undefined }
  if (!agentMayDecide(answer)) { log('let-through'); return undefined }
  log('sent-back')
  c.asks.sentBack(a.key)
  return { isError: true, text: sentBack(answer) }
}
