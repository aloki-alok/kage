import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { agentMayDecide, JUDGED_CHARS, judgePrompt, missesOwnerWords, ownerSaidIn, SAID_KEPT, sentBack } from '../../core/ask-judge.ts'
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
  let said: string[] = [], unheld = false
  return {
    heard(key: string, m: Task) {
      sentBackTo.delete(key)
      unheld ||= missesOwnerWords(m, said.length > 0)
      if (m.fromOwner) said = ownerSaidIn(m.content, said)
      unheld ||= said.length > SAID_KEPT
      said = said.slice(-SAID_KEPT)
    },
    resumed() { unheld ||= !said.length },
    unheld: () => unheld,
    said: () => said,
    wasSentBack: (key: string) => sentBackTo.has(key),
    sentBack: (key: string) => void sentBackTo.add(key),
  }
}

function policyText(path: string): string {
  try { return readFileSync(path, 'utf8').trim() } catch { return '' }
}

type Verdict = 'sent-back' | 'let-through' | 'failed' | 'skipped-long' | 'skipped-unheld' | 'asked-again'
type Ask = { key: string; text: string; waiting: string; kind?: string; reach?: string; stops_job?: string }

function alwaysTheOwners(c: ToolContext, a: Ask): boolean {
  if (c.o.kagelet || c.o.dreaming || a.kind || a.reach || a.stops_job) return true
  if (!c.ownerNow(a.key) || c.askers.get(a.key) || c.agents.get(a.key) || c.followed.task()) return true
  return Boolean(findSecret(`${a.waiting}\n${a.text}`))
}

export async function judgeAsk(c: ToolContext, a: Ask): Promise<Result | undefined> {
  if (alwaysTheOwners(c, a)) return undefined
  const policy = policyText(c.o.decidePolicy ? tilde(c.o.decidePolicy, homedir()) : join(c.o.dir, 'decide.md'))
  if (!policy) return undefined
  const log = (detail: Verdict) => c.o.ledgers.event({ kind: 'decide', who: whoOf(a.key), trace: '', detail })
  if (c.asks.unheld()) { log('skipped-unheld'); return undefined }
  if (c.asks.wasSentBack(a.key)) { log('asked-again'); return undefined }
  const said = c.asks.said(), ask = `${a.waiting}\n${a.text}`
  if ([...said, ask].some(t => t.length > JUDGED_CHARS)) { log('skipped-long'); return undefined }
  const judge = c.o.judge ?? (p => claudeOnce({ ...p, model: MODEL, cwd: emptyRoom(c.o.dir), tools: '', timeoutMs: TIMEOUT_MS }))
  let answer: string
  try { answer = await judge(judgePrompt({ policy, said, ask })) } catch (e) {
    log('failed')
    logLine('the ask judge failed, so the ask went to the owner', e instanceof Error ? e.message : typeof e)
    return undefined
  }
  if (!agentMayDecide(answer)) { log('let-through'); return undefined }
  log('sent-back')
  c.asks.sentBack(a.key)
  return { isError: true, text: sentBack(answer) }
}
