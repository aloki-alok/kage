import { setTimeout as sleep } from 'node:timers/promises'
import { TASK_CUT_NOTE, carryOn, cutNote, greeting, newsPrompt, onlyHum, sessionNews, spokenParts, timeLine, type SessionLine, type TalkEvent } from '../../core/talk.ts'
import { openTarget, type OpenTarget } from '../../core/talk-open.ts'
import type { Brain } from './brain.ts'
import type { Desk } from './desk.ts'
import type { TalkNote } from './log.ts'
import { newsBox } from './newsbox.ts'

export type Parts = { now?: () => Date; open?: (target: OpenTarget) => Promise<string>; hear: (pcm: Buffer) => Promise<string>; brain: Brain; speak: (text: string, signal: AbortSignal) => AsyncIterable<Buffer>; desk: Desk; cap: { full: (now: number) => boolean; add: (now: number) => void } }
type Tell = (e: TalkEvent) => void
type Ask = { prompt: string; lines?: SessionLine[]; tell: Tell; signal: AbortSignal; heard?: string | undefined; news?: true }

const LEAVING_WAIT_MS = 1_000
const OPEN_AS_SAID = 'Open what I just asked for, on my computer.'
const unlogged: TalkNote = () => {}
const shownToCaller = () => undefined

async function aloud(speak: Parts['speak'], { text, tell, signal }: { text: string; tell: Tell; signal: AbortSignal }): Promise<string | undefined> {
  try { for await (const pcm of speak(text, signal)) tell({ pcm: pcm.toString('base64') }) } catch (e) {
    if (!signal.aborted) return e instanceof Error ? e.message : String(e)
  }
}

type On = { opened: (text: string) => void; note: TalkNote }

function handing(o: Parts, over: AbortSignal, on: On) {
  const state = { taskNews: '', taskOpen: false }

  async function hand({ task, to }: { task: string; to?: number }, heard: string, tell: Tell) {
    state.taskOpen = false
    await o.desk.hand(task, heard, to).then(({ place, held }) => {
      if (held) state.taskNews = `[The task "${task}" is waiting, because that session is open in a terminal. It starts when they leave it.]\n`
      tell({ task, ...place && { place }, ...held && { held } })
    }, (e: Error) => {
      state.taskNews = `[The task "${task}" could not start: ${e.message}]\n`
      tell({ error: `Kage did not take that task: ${e.message}` })
    })
  }

  async function open(what: string, heard: string, tell: Tell) {
    const target = openTarget(what, heard)
    if (!o.open || !target) return hand({ task: OPEN_AS_SAID }, heard, tell)
    state.taskOpen = false
    const name = target.app ?? new URL(target.url!).hostname, began = Date.now()
    on.note('open', { task: `Open ${name}` })
    tell({ note: `Opening ${name}` })
    void o.open(target).then(text => {
      on.note('opened', { text, ms: Date.now() - began })
      if (!over.aborted) on.opened(text)
    }, (e: Error) => {
      on.note('open failed', { why: e.message })
      if (!over.aborted) return openedByKage(name, heard)
    })
  }

  const openedByKage = (name: string, heard: string) => o.desk.hand(`Open ${name} on my computer.`, heard).then(
    () => on.opened(`${name} did not open, so Kage looks for it now.`),
    (e: Error) => on.opened(`${name} did not open, and Kage did not take the task: ${e.message}`))

  return { state, hand, open }
}

function turnNotes(state: { taskNews: string; taskOpen: boolean }) {
  let news = '', untold = '', asked: string | undefined
  let cutOff: { heard: string | undefined; heardNone: boolean } | undefined, owed: typeof cutOff
  return {
    promptFor(heard: string, cut: string, last: { said: string[]; news: boolean }) {
      const open = state.taskOpen ? asked : undefined, toldAgain = last.news && cut === 'early'
      cutOff = cut && !toldAgain ? { heard: open, heardNone: cut === 'early' } : undefined
      asked = open === undefined ? heard : `${open} ${heard}`
      news = `${untold}${state.taskNews}`
      state.taskNews = ''
      untold = ''
      return `${news}${cutNote(cut, last.said)}${state.taskOpen ? TASK_CUT_NOTE : ''}${heard}`
    },
    ignored() { untold = news; owed = cutOff },
    carryOn() {
      const now = owed
      owed = undefined
      if (now) asked = now.heard
      return now && { prompt: carryOn(now.heardNone), heard: now.heard }
    },
  }
}

function talker(o: Parts, over: AbortSignal, on: On) {
  let current: { stop: AbortController; done: Promise<void> } | undefined
  let said: string[] = []
  let leaving = false, wasNews = false
  const { state, hand, open } = handing(o, over, on), notes = turnNotes(state)
  const known = new Map<number, string>()

  async function answer({ prompt, lines: sessions = [], tell, signal, heard, news }: Ask) {
    const lines: string[] = []
    let toldError = false
    said = lines
    wasNews = news === true
    state.taskOpen = heard !== undefined
    if (o.brain.fresh()) known.clear()
    for await (const part of spokenParts(o.brain.think(`${timeLine(o.now?.() ?? new Date())}${sessionNews(sessions, known)}${prompt}`, signal))) {
      if (signal.aborted) return
      for (const s of sessions) known.set(s.n, s.text)
      if ('say' in part) {
        tell({ say: part.say, n: lines.push(part.say) - 1 })
        const error = await aloud(o.speak, { text: part.say, tell, signal })
        if (error && !toldError) { toldError = true; tell({ error }) }
      } else if ('ignored' in part) { notes.ignored(); tell(part) }
      else if (heard === undefined) continue
      else if ('act' in part) { leaving = part.act === 'hangup'; tell({ act: part.act }) }
      else if ('open' in part) await open(part.open, heard, tell)
      else await hand(part, heard, tell)
    }
    if (signal.aborted) return
    state.taskOpen = false
    const { read, wrote } = o.brain.used()
    tell({ used: read + wrote })
  }

  return {
    busy: () => current?.done,
    leaving: () => leaving,
    carryOn: notes.carryOn,
    promptFor(heard: string, cut: string) {
      leaving = false
      return notes.promptFor(heard, cut, { said, news: wasNews })
    },
    say(ask: Ask) {
      current?.stop.abort()
      const stop = new AbortController(), signal = AbortSignal.any([ask.signal, stop.signal, over])
      const done = answer({ ...ask, signal }).catch((e: Error) => { if (!signal.aborted) throw e }).then(() => !signal.aborted)
      const mine = { stop, done: done.then(() => {}, shownToCaller) }
      current = mine
      return done.finally(() => { if (current === mine) current = undefined })
    },
  }
}

export function talkLine(o: Parts, note = unlogged) {
  const over = new AbortController(), box = newsBox(o.desk.news), talk = talker(o, over.signal, { opened: box.add, note })
  let hearing: Promise<unknown> | undefined

  async function wordsIn(clip: Buffer) {
    const words = o.hear(clip), settled = words.then(() => {}, shownToCaller).then(() => { if (hearing === settled) hearing = undefined })
    hearing = settled
    const heard = await words
    return onlyHum(heard) ? '' : heard
  }

  return {
    async start(tell: Tell, signal: AbortSignal) { await talk.say({ prompt: greeting(o.desk.recent, o.desk.open), lines: o.desk.sessions(), tell, signal }) },
    async turn(clip: Buffer, cut: string, tell: Tell, signal: AbortSignal) {
      const heard = await wordsIn(clip)
      if (signal.aborted || over.signal.aborted) return
      tell({ heard })
      if (!heard) return
      box.ownerSpoke({ heardNone: cut === 'early' })
      if (o.cap.full(Date.now())) throw new Error('That is a lot of talking for one hour. Try again later, or raise the hourly limit in Settings, Voice.')
      o.cap.add(Date.now())
      const whole = await talk.say({ prompt: talk.promptFor(heard, cut), lines: o.desk.sessions(), tell, signal, heard })
      const rest = whole ? talk.carryOn() : undefined
      if (rest) await talk.say({ ...rest, tell, signal })
    },
    async news(tell: Tell, signal: AbortSignal, waitMs = 25_000) {
      if (talk.leaving()) await sleep(Math.min(waitMs, LEAVING_WAIT_MS))
      if (!await box.arrived(AbortSignal.any([signal, over.signal]), waitMs)) return
      for (let wait = talk.busy() ?? hearing; wait && !signal.aborted; wait = talk.busy() ?? hearing) await wait
      if (signal.aborted || over.signal.aborted || talk.leaving()) return
      const got = box.take()
      if (!got) return
      note('news', got)
      tell({ news: true })
      await talk.say({ prompt: newsPrompt(got.texts, got.cards, got), tell, signal, news: true }).catch((e: Error) => { box.notTold(); throw e })
    },
    end() {
      over.abort()
      o.brain.forget()
      const { answers, read, reused, wrote } = o.brain.used()
      if (answers) console.error(`kage talk: ${answers} answers, ${read} tokens read (${reused} reused), ${wrote} written`)
    },
  }
}
