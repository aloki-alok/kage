import { setTimeout as sleep } from 'node:timers/promises'
import { greeting, newsPrompt, onlyHum, onlyNods, sessionNews, spokenParts, timeLine, type SessionLine, type Spoken, type TalkAct, type TalkEvent } from '../../core/talk.ts'
import { openTarget, type OpenTarget } from '../../core/talk-open.ts'
import type { Whose } from '../../core/owner-voice.ts'
import type { Brain } from './brain.ts'
import { cutTurns, type Turn } from './cut-turns.ts'
import type { Desk } from './desk.ts'
import type { TalkNote } from './log.ts'
import { newsBox } from './newsbox.ts'

export type Parts = { now?: () => Date; open?: (target: OpenTarget) => Promise<string>; hear: (pcm: Buffer) => Promise<string>; whose?: (pcm: Buffer) => Promise<Whose | undefined>; brain: Brain; speak: (text: string, signal: AbortSignal, changed?: (why: string) => void) => AsyncIterable<Buffer>; desk: Desk; cap: { full: (now: number) => boolean; add: (now: number) => void } }
type Tell = (e: TalkEvent) => void
type Ask = { prompt: string; lines?: SessionLine[]; tell: Tell; signal: AbortSignal; heard?: string | undefined; turn: Turn }

const SILENT_WAIT_MS = 1_000
const OPEN_AS_SAID = 'Open what I just asked for, on my computer.'
const unlogged: TalkNote = () => {}
const shownToCaller = () => undefined

async function aloud(speak: Parts['speak'], { text, tell, signal }: { text: string; tell: Tell; signal: AbortSignal }): Promise<string | undefined> {
  try { for await (const pcm of speak(text, signal, why => tell({ note: why, stays: true }))) tell({ pcm: pcm.toString('base64') }) } catch (e) {
    if (!signal.aborted) return e instanceof Error ? e.message : String(e)
  }
}

type On = { opened: (text: string) => void; note: TalkNote }

function handing(o: Parts, over: AbortSignal, on: On) {
  const state = { taskNews: '' }

  async function hand({ task, to }: { task: string; to?: number }, heard: string, tell: Tell) {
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

type Taking = Pick<ReturnType<typeof handing>, 'hand' | 'open'> & Pick<Desk, 'learn'> & { note: TalkNote; turns: ReturnType<typeof cutTurns>; call: { leaving: boolean; quiet: boolean } }
function tagTaker({ turns, hand, open, learn, note, call }: Taking) {
  function act(turn: Turn, what: TalkAct, tell: Tell) {
    turn.bye = call.leaving = what === 'hangup'
    call.quiet = what === 'quiet'
    if (!call.quiet) tell({ act: what })
  }

  function save(word: string) {
    note('learned', { word })
    void learn(word).catch((e: Error) => note('not learned', { word, why: e.message }))
  }

  function answered() {
    turns.answers()
    call.quiet = false
  }

  async function take(part: Exclude<Spoken, { say: string }>, { turn, heard, tell }: Ask) {
    if ('ignored' in part) { turns.ignored(turn); return tell(part) }
    if (heard === undefined) return
    answered()
    if ('act' in part) return act(turn, part.act, tell)
    if ('learn' in part) return turn.said.length ? save(part.learn) : undefined
    turn.acted = true
    return 'open' in part ? open(part.open, heard, tell) : hand(part, turn.request ?? heard, tell)
  }
  return { take, answered }
}

const tokens = (brain: Brain) => { const { read, wrote } = brain.used(); return read + wrote }

function talker(o: Parts, over: AbortSignal, on: On) {
  let current: { stop: AbortController; done: Promise<void> } | undefined, replying: Promise<void> | undefined
  const { state, hand, open } = handing(o, over, on), turns = cutTurns(), call = { leaving: false, quiet: false }
  const { take, answered } = tagTaker({ turns, hand, open, call, learn: o.desk.learn, note: on.note }), known = new Map<number, string>()

  async function answer(ask: Ask) {
    const { prompt, lines: sessions = [], tell, signal, turn } = ask
    let toldError = false, empty = true
    if (o.brain.fresh()) known.clear()
    for await (const part of spokenParts(o.brain.think(`${timeLine(o.now?.() ?? new Date())}${sessionNews(sessions, known)}${prompt}`, signal))) {
      if (signal.aborted) return
      empty = false
      for (const s of sessions) known.set(s.n, s.text)
      if (!('say' in part)) { await take(part, ask); continue }
      answered()
      tell({ say: part.say, n: turn.said.push(part.say) - 1 })
      const error = await aloud(o.speak, { text: part.say, tell, signal })
      if (error && !toldError) { toldError = true; tell({ error }) }
    }
    if (signal.aborted) return
    if (empty) turns.answers()
    turn.ended = true
    tell({ used: tokens(o.brain) })
  }

  function say(ask: Ask): Promise<boolean> {
    current?.stop.abort()
    const stop = new AbortController(), signal = AbortSignal.any([ask.signal, stop.signal, over])
    const done = answer({ ...ask, signal }).catch((e: Error) => { if (signal.aborted) return; ask.turn.failed = true; throw e }).then(() => !signal.aborted)
    const mine = { stop, done: done.then(() => {}, shownToCaller) }
    current = mine
    return done.finally(() => { if (current === mine) current = undefined })
  }

  function wholeReply(reply: Promise<void>): Promise<void> {
    const mine = reply.catch(shownToCaller).then(() => { if (replying === mine) replying = undefined })
    replying = mine
    return reply
  }

  async function finishCutOff(tell: Tell, signal: AbortSignal) {
    const rest = turns.takeCutOff()
    if (rest === 'bye') { call.leaving = true; tell({ act: 'hangup' }) }
    else if (rest && (rest.words !== undefined || !call.quiet)) await say({ prompt: rest.prompt, heard: rest.words, tell, signal, turn: turns.begin('again', rest.words, rest.asked, rest.request) })
  }

  return {
    busy: () => replying ?? current?.done,
    quiet: () => call.quiet, silent: () => call.leaving || call.quiet,
    unanswered: turns.unanswered, tellingNotAsking: turns.tellingNotAsking,
    tellThem: (kind: 'news' | 'greeting', ask: Omit<Ask, 'turn'>) => say({ ...ask, turn: turns.begin(kind) }),
    async reply({ heard, cut, ...ask }: { heard: string; cut: string } & Omit<Ask, 'turn' | 'prompt' | 'heard'>) {
      call.leaving = false
      const { prompt, notes } = turns.heard(heard, cut, state.taskNews), turn = turns.begin('owner', heard)
      turn.notes = notes
      state.taskNews = ''
      await wholeReply(say({ ...ask, prompt, heard, turn }).then(whole => whole ? finishCutOff(ask.tell, ask.signal) : undefined))
    },
  }
}

export function talkLine(o: Parts, note = unlogged) {
  const over = new AbortController(), box = newsBox(o.desk.news), talk = talker(o, over.signal, { opened: box.add, note })
  let hearing: Promise<unknown> | undefined

  async function whoSpoke(clip: Buffer) {
    const began = Date.now()
    try {
      const whose = await o.whose?.(clip)
      if (whose) note('whose', { ...whose, ms: Date.now() - began })
      return whose
    } catch (e) { note('voice check failed', { why: e instanceof Error ? e.message : String(e) }) }
  }

  async function wordsIn(clip: Buffer, cut: string, talking: Buffer) {
    const both = Promise.all([o.hear(clip), whoSpoke(talking)]), settled = both.then(() => {}, shownToCaller).then(() => { if (hearing === settled) hearing = undefined })
    hearing = settled
    const [words, whose] = await both, heard = onlyHum(words) || (onlyNods(words) && talk.tellingNotAsking(cut)) ? '' : words
    return whose?.mine === false ? { heard: '', stranger: Boolean(heard) } : { heard, stranger: false }
  }

  async function owned(clip: Buffer, cut: string, tell: Tell, signal: AbortSignal, talking: Buffer) {
    const { heard, stranger } = await wordsIn(clip, cut, talking)
    if (signal.aborted || over.signal.aborted) return
    tell({ heard })
    if (stranger) tell({ note: 'Ignored another voice' })
    if (!heard) return
    box.ownerSpoke({ heardNone: cut === 'early' })
    if (o.cap.full(Date.now())) {
      talk.unanswered(heard)
      throw new Error('That is a lot of talking for one hour. Try again later, or raise the hourly limit in Settings, Voice.')
    }
    o.cap.add(Date.now())
    await talk.reply({ heard, cut, lines: o.desk.sessions(), tell, signal })
  }

  return {
    async start(tell: Tell, signal: AbortSignal) { await talk.tellThem('greeting', { prompt: greeting(o.desk.recent, o.desk.open), lines: o.desk.sessions(), tell, signal }) },
    turn: (clip: Buffer, cut: string, tell: Tell, signal: AbortSignal, talking = clip) => owned(clip, cut, tell, signal, talking).finally(() => {
      if (talk.quiet() && !signal.aborted && !over.signal.aborted) tell({ act: 'quiet' })
    }),
    async news(tell: Tell, signal: AbortSignal, waitMs = 25_000) {
      if (talk.silent()) await sleep(Math.min(waitMs, SILENT_WAIT_MS))
      if (!await box.arrived(AbortSignal.any([signal, over.signal]), waitMs)) return
      for (let wait = talk.busy() ?? hearing; wait && !signal.aborted; wait = talk.busy() ?? hearing) await wait
      if (signal.aborted || over.signal.aborted || talk.silent()) return
      const got = box.take()
      if (!got) return
      note('news', got)
      tell({ news: true })
      const whole = await talk.tellThem('news', { prompt: newsPrompt(got.texts, got.cards, got), tell, signal }).catch((e: Error) => { box.notTold(); throw e })
      if (!whole && signal.aborted) box.notTold()
    },
    end() {
      over.abort()
      o.brain.forget()
      const { answers, read, reused, wrote } = o.brain.used()
      if (answers) console.error(`kage talk: ${answers} answers, ${read} tokens read (${reused} reused), ${wrote} written`)
    },
  }
}
