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
type End = { transcript: string; detail: string }
const CARDS_WAIT_MS = 2_000
const keepWaiting = (e: Error): undefined => { if (!HUB_GONE.has(e.message)) throw e }
const sizeOf = (file: string) => { try { return statSync(file).size } catch { return 0 } }

function turnEnds() {
  const db = openReadOnly(DB)
  const startId = Number((db.prepare('select coalesce(max(id), 0) n from events').get() as { n: number }).n)
  return {
    fileOf: (key: string) => { const r = db.prepare('select claude_id from sessions where key = ?').get(key) as { claude_id?: string } | undefined; return r?.claude_id ? `${TRANSCRIPTS}/${r.claude_id}.jsonl` : '' },
    endOf: (key: string, since: string) => db.prepare("select transcript, detail from events where id > ? and kind = 'run.end' and who = ? and at >= ? order by id limit 1").get(startId, whoOf(key), since) as End | undefined,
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

function turnReader(key: string, opening: string, { fileOf, endOf }: ReturnType<typeof turnEnds>, added: (file: string) => string[]) {
  let readAt: string | undefined, answers = 0
  const lineAt = (raw: string) => new Date(stepTime(raw) ?? Date.now()).toISOString()
  const repliesSince = (raw: string) => {
    if (readAt && userLineWith(raw, APPROVAL_ANSWER)) { readAt = lineAt(raw); answers += raw.split(APPROVAL_ANSWER).length - 1 }
    if (readAt) return repliesIn(raw)
    if (userLineWith(raw, opening)) readAt = lineAt(raw)
    return []
  }
  return () => {
    const since = readAt, ended = since ? endOf(key, since) : undefined
    const files = new Set([fileOf(key), ...ended?.transcript ? [ended.transcript] : []])
    const replies = [...files].flatMap(added).flatMap(repliesSince)
    return { replies, answers, ended: since === readAt ? ended : undefined }
  }
}

function failureOf(ended?: End) {
  const outcome = ended && outcomeOf(ended.detail)
  return outcome && outcome !== 'ok' && outcome !== 'nothing_posted' ? outcome : undefined
}

function waitingCards(key: string, place: string) {
  const announced = new Set<string>(), held = new Set<string>()
  let cards: AppCard[] = []
  return async () => {
    const answer = await askHub<{ rows?: AppCard[] }>({ type: 'cards' }, CARDS_WAIT_MS).catch(keepWaiting)
    if (Array.isArray(answer?.rows)) cards = answer.rows.filter(c => c.key === key)
    for (const card of cards.filter(c => !announced.has(c.id))) {
      console.error(`${place} waits for the owner to answer: ${card.title}`)
      announced.add(card.id)
      if (card.held) held.add(card.id)
    }
    return { cards, answered: [...held].filter(id => !cards.some(c => c.id === id)).length }
  }
}

const askedLine = (key: string, place: string, question: string) => callingAgent()
  ? `${place} waits on the owner's answer: ${question}\nThe owner answers it in the Kage app. Read the chat later with kage thread read ${key}.`
  : `${place} waits on your answer: ${question}\nAnswer with kage thread send ${key} <text>.`

async function printTurn({ out, key, place, opening, span, timeoutMs }: Turn, ends: ReturnType<typeof turnEnds>, added: (file: string) => string[]) {
  const said: string[] = [], next = turnReader(key, opening, ends, added), cardsNow = waitingCards(key, place), deadline = Date.now() + timeoutMs
  let question: string | undefined, answersSeen = 0
  const finish = async (state: 'done' | 'asks' | 'failed' | 'timeout', more: object = {}) => {
    if (state === 'failed' || state === 'timeout') process.exitCode = 1
    if (out.json) await printJson({ key, state, replies: said, question, ...more }, out.jq)
  }
  for (;;) {
    const { cards, answered } = await cardsNow(), { replies, answers, ended } = next(), failure = failureOf(ended)
    if (answers > answersSeen) { answersSeen = answers; question = undefined }
    for (const reply of replies) {
      said.push(reply.text)
      if (!out.json) console.log(reply.text)
      question = reply.asksOwner || question
    }
    const settled = !cards.length && answers >= answered
    if (failure || (settled && (ended || question))) {
      if (failure) console.error(`${place} failed: ${failure}.`)
      else if (question) console.error(askedLine(key, place, question))
      return finish(failure ? 'failed' : question ? 'asks' : 'done')
    }
    if (Date.now() >= deadline) {
      console.error(`No end of the turn within ${span}. It goes on: follow it with kage thread follow ${key}.`)
      return finish('timeout', cards.length ? { needsYes: cards.map(c => c.title) } : {})
    }
    await new Promise(res => setTimeout(res, Math.min(500, deadline - Date.now())))
  }
}

export function repliesFrom() {
  const ends = turnEnds(), { skip, added } = tailOf()
  return {
    skipWritten: (key: string) => skip(ends.fileOf(key)),
    print: (turn: Turn) => printTurn(turn, ends, added),
  }
}
