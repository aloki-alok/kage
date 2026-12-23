import { setTimeout as sleep } from 'node:timers/promises'
import { TASK_CUT_NOTE, cutNote, greeting, newsPrompt, onlyHum, sessionNews, spokenParts, timeLine, type SessionLine, type TalkEvent } from '../../core/talk.ts'
import type { Brain } from './brain.ts'
import type { Desk } from './desk.ts'
import { newsBox } from './newsbox.ts'

export type Parts = { now?: () => Date; hear: (pcm: Buffer) => Promise<string>; brain: Brain; speak: (text: string, signal: AbortSignal) => AsyncIterable<Buffer>; desk: Desk; cap: { full: (now: number) => boolean; add: (now: number) => void } }
type Tell = (e: TalkEvent) => void
type Ask = { prompt: string; lines?: SessionLine[]; tell: Tell; signal: AbortSignal; heard?: string }

const LEAVING_WAIT_MS = 1_000
const shownToCaller = () => undefined

async function aloud(speak: Parts['speak'], { text, tell, signal }: { text: string; tell: Tell; signal: AbortSignal }): Promise<string | undefined> {
  try { for await (const pcm of speak(text, signal)) tell({ pcm: pcm.toString('base64') }) } catch (e) {
    if (!signal.aborted) return e instanceof Error ? e.message : String(e)
  }
}

function talker(o: Parts, over: AbortSignal) {
  let current: { stop: AbortController; done: Promise<void> } | undefined
  let said: string[] = []
  let taskNews = ''
  let taskOpen = false, leaving = false
  const known = new Map<number, string>()

  async function hand({ task, to }: { task: string; to?: number }, heard: string, tell: Tell) {
    taskOpen = false
    await o.desk.hand(task, heard, to).then(({ place, held }) => {
      if (held) taskNews = `[The task "${task}" is waiting, because that session is open in a terminal. It starts when they leave it.]\n`
      tell({ task, ...place && { place }, ...held && { held } })
    }, (e: Error) => {
      taskNews = `[The task "${task}" could not start: ${e.message}]\n`
      tell({ error: `Kage did not take that task: ${e.message}` })
    })
  }

  async function answer({ prompt, lines: sessions = [], tell, signal, heard }: Ask) {
    const lines: string[] = []
    let toldError = false
    said = lines
    taskOpen = heard !== undefined
    if (o.brain.fresh()) known.clear()
    for await (const part of spokenParts(o.brain.think(`${timeLine(o.now?.() ?? new Date())}${sessionNews(sessions, known)}${prompt}`, signal))) {
      if (signal.aborted) return
      for (const s of sessions) known.set(s.n, s.text)
      if ('say' in part) {
        tell({ say: part.say, n: lines.push(part.say) - 1 })
        const error = await aloud(o.speak, { text: part.say, tell, signal })
        if (error && !toldError) { toldError = true; tell({ error }) }
      } else if (heard === undefined) continue
      else if ('act' in part) { leaving = part.act === 'hangup'; tell({ act: part.act }) }
      else await hand(part, heard, tell)
    }
    taskOpen = false
    const { read, wrote } = o.brain.used()
    tell({ used: read + wrote })
  }

  return {
    busy: () => current?.done,
    leaving: () => leaving,
    promptFor(heard: string, cut: string) {
      leaving = false
      const prompt = `${taskNews}${cutNote(cut, said)}${taskOpen ? TASK_CUT_NOTE : ''}${heard}`
      taskNews = ''
      return prompt
    },
    say(ask: Ask) {
      current?.stop.abort()
      const stop = new AbortController(), signal = AbortSignal.any([ask.signal, stop.signal, over])
      const done = answer({ ...ask, signal }).catch((e: Error) => { if (!signal.aborted) throw e })
      const mine = { stop, done: done.catch(shownToCaller) }
      current = mine
      return done.finally(() => { if (current === mine) current = undefined })
    },
  }
}

export function talkLine(o: Parts) {
  const over = new AbortController(), talk = talker(o, over.signal), box = newsBox(o.desk.news)
  let hearing: Promise<unknown> | undefined

  async function wordsIn(clip: Buffer) {
    const words = o.hear(clip), settled = words.then(() => {}, shownToCaller).then(() => { if (hearing === settled) hearing = undefined })
    hearing = settled
    const heard = await words
    return onlyHum(heard) ? '' : heard
  }

  return {
    start: (tell: Tell, signal: AbortSignal) => talk.say({ prompt: greeting(o.desk.recent, o.desk.open), lines: o.desk.sessions(), tell, signal }),
    async turn(clip: Buffer, cut: string, tell: Tell, signal: AbortSignal) {
      const heard = await wordsIn(clip)
      if (signal.aborted || over.signal.aborted) return
      tell({ heard })
      if (!heard) return
      box.ownerSpoke({ heardNone: cut === 'early' })
      if (o.cap.full(Date.now())) throw new Error('That is a lot of talking for one hour. Try again later, or raise the hourly limit in Settings, Voice.')
      o.cap.add(Date.now())
      await talk.say({ prompt: talk.promptFor(heard, cut), lines: o.desk.sessions(), tell, signal, heard })
    },
    async news(tell: Tell, signal: AbortSignal, waitMs = 25_000) {
      if (talk.leaving()) await sleep(Math.min(waitMs, LEAVING_WAIT_MS))
      if (!await box.arrived(AbortSignal.any([signal, over.signal]), waitMs)) return
      for (let wait = talk.busy() ?? hearing; wait && !signal.aborted; wait = talk.busy() ?? hearing) await wait
      if (signal.aborted || over.signal.aborted || talk.leaving()) return
      const got = box.take()
      if (!got) return
      tell({ news: true })
      await talk.say({ prompt: newsPrompt(got.texts, got.cards, got), tell, signal }).catch((e: Error) => { box.notTold(); throw e })
    },
    end() {
      over.abort()
      o.brain.forget()
      const { answers, read, reused, wrote } = o.brain.used()
      if (answers) console.error(`kage talk: ${answers} answers, ${read} tokens read (${reused} reused), ${wrote} written`)
    },
  }
}
