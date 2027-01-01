import { statSync } from 'node:fs'
import type { AppCard } from '../core/app-contract.ts'
import { outcomeOf, whoOf } from '../core/events.ts'
import { APPROVAL_ANSWER } from '../core/task.ts'
import { repliesIn, stepTime, userLineWith } from '../core/transcript.ts'
import { openReadOnly } from '../runtime/sqlite.ts'
import { HUB_GONE } from '../runtime/hub-client.ts'
import { newLines } from '../runtime/transcript-tail.ts'
import { callingAgent } from './calling-agent.ts'
import { askHub, DB, TRANSCRIPTS } from './home.ts'
import { printJson, type Output } from './output.ts'

type Turn = { out: Output; key: string; place: string; opening: string; span: string; timeoutMs: number }
type Watch = { ends: ReturnType<typeof turnEnds>; added: (file: string) => string[]; before: ReadonlySet<string> }
type End = { transcript: string; detail: string }
const CARDS_WAIT_MS = 2_000
const keepWaiting = (e: Error): undefined => { if (!HUB_GONE.has(e.message)) throw e }
const sizeOf = (file: string) => { try { return statSync(file).size } catch { return 0 } }

function turnEnds() {
  const db = openReadOnly(DB)
  const startId = Number((db.prepare('select coalesce(max(id), 0) n from events').get() as { n: number }).n)
  return {
    fileOf: (key: string) => { const r = db.prepare('select claude_id from sessions where key = ?').get(key) as { claude_id?: string } | undefined; return r?.claude_id ? `${TRANSCRIPTS}/${r.claude_id}.jsonl` : '' },
    endsOf: (key: string, since: string) => db.prepare("select transcript, detail from events where id > ? and kind = 'run.end' and who = ? and at >= ? order by id").all(startId, whoOf(key), since) as End[],
  }
}

function tailOf() {
  const read = new Map<string, number>()
  return {
    skip: (file: string) => { if (file) read.set(file, sizeOf(file)) },
    added(file: string) {
      if (!file) return []
      const { lines, offset } = newLines(file, read.get(file) ?? 0)
      read.set(file, offset)
      return lines
    },
  }
}

const OWNER_ANSWERED = 'the owner answered a held step'
type Said = ReturnType<typeof repliesIn>[number] | typeof OWNER_ANSWERED

function turnReader(key: string, opening: string, { fileOf, endsOf }: ReturnType<typeof turnEnds>, added: (file: string) => string[]) {
  let readAt: string | undefined
  const repliesSince = (raw: string): Said[] => {
    if (readAt) return userLineWith(raw, APPROVAL_ANSWER) ? [OWNER_ANSWERED] : repliesIn(raw)
    if (userLineWith(raw, opening)) readAt = new Date(stepTime(raw) ?? Date.now()).toISOString()
    return []
  }
  return () => {
    const ends = readAt ? endsOf(key, readAt) : []
    const files = new Set([fileOf(key), ...ends.map(e => e.transcript).filter(Boolean)])
    return { said: [...files].flatMap(added).flatMap(repliesSince), ends }
  }
}

function failureOf(ended?: End) {
  const outcome = ended && outcomeOf(ended.detail)
  return outcome && outcome !== 'ok' && outcome !== 'nothing_posted' ? outcome : undefined
}

type CardsNow = { rows: AppCard[]; unfinished: string[] }
const askCards = async (): Promise<CardsNow | undefined> => {
  const answer = await askHub<Partial<CardsNow>>({ type: 'cards' }, CARDS_WAIT_MS).catch(keepWaiting)
  return Array.isArray(answer?.rows) ? { rows: answer.rows, unfinished: answer.unfinished ?? [] } : undefined
}

function waitingCards(key: string, place: string, before: ReadonlySet<string>) {
  const announced = new Set<string>()
  let open: AppCard[] = [], unfinished = false, raisedHeld = false
  return async () => {
    const now = await askCards()
    if (now) {
      open = now.rows.filter(c => c.key === key && !(c.held && before.has(c.id)))
      unfinished = now.unfinished.includes(key)
      raisedHeld ||= open.some(c => c.held)
    }
    for (const card of open.filter(c => !announced.has(c.id))) {
      console.error(`${place} waits for the owner to answer: ${card.title}`)
      announced.add(card.id)
    }
    return { open, answerRuns: raisedHeld && unfinished, raisedHeld }
  }
}

const askedLine = (key: string, place: string, question: string) => callingAgent()
  ? `${place} waits on the owner's answer: ${question}\nThe owner answers it in the Kage app. Read the chat later with kage thread read ${key}.`
  : `${place} waits on your answer: ${question}\nAnswer with kage thread send ${key} <text>.`

async function printTurn({ out, key, place, opening, span, timeoutMs }: Turn, { ends: from, added, before }: Watch) {
  const replies: string[] = [], next = turnReader(key, opening, from, added), cardsNow = waitingCards(key, place, before), deadline = Date.now() + timeoutMs
  let question: string | undefined
  const finish = async (state: 'done' | 'asks' | 'failed' | 'timeout', more: object = {}) => {
    if (state === 'failed' || state === 'timeout') process.exitCode = 1
    if (out.json) await printJson({ key, state, replies, question, ...more }, out.jq)
  }
  for (;;) {
    const { open, answerRuns, raisedHeld } = await cardsNow(), { said, ends } = next()
    for (const reply of said) {
      if (reply === OWNER_ANSWERED) { question = undefined; continue }
      replies.push(reply.text)
      if (!out.json) console.log(reply.text)
      question = reply.asksOwner || question
    }
    const failure = failureOf(raisedHeld ? ends.at(-1) : ends[0])
    if (failure || (!open.length && !answerRuns && (ends.length || question))) {
      if (failure) console.error(`${place} failed: ${failure}.`)
      else if (question) console.error(askedLine(key, place, question))
      return finish(failure ? 'failed' : question ? 'asks' : 'done')
    }
    if (Date.now() >= deadline) {
      console.error(`No end of the turn within ${span}. It goes on: follow it with kage thread follow ${key}.`)
      return finish('timeout', open.length ? { needsYes: open.map(c => c.title) } : {})
    }
    await new Promise(res => setTimeout(res, Math.min(500, deadline - Date.now())))
  }
}

export function repliesFrom() {
  const ends = turnEnds(), { skip, added } = tailOf(), before = new Set<string>()
  return {
    async skipWritten(key: string) {
      skip(ends.fileOf(key))
      for (const c of (await askCards())?.rows ?? []) before.add(c.id)
    },
    print: (turn: Turn) => printTurn(turn, { ends, added, before }),
  }
}
