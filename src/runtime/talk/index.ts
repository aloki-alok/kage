import { mkdirSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import { hourCap, readBody } from '../../connectors/webhook.ts'
import type { Config } from '../../core/config.ts'
import { persona, talkVoice, wav, type TalkEvent, type TalkFact, type TalkStep } from '../../core/talk.ts'
import { isMacVoice, TALK_DEFAULTS, type TalkVoice } from '../../core/talk-options.ts'
import { isVoiceStep } from '../../core/app-contract.ts'
import { HUB_GONE } from '../hub-client.ts'
import { openBrain } from './brain.ts'
import { openDesk, type AskHub } from './desk.ts'
import { MIC_RATE, openEar } from './ear.ts'
import { earKeeper, untilStopped } from './ears.ts'
import { knownVoices } from './known-voices.ts'
import { talkLine, type Parts } from './line.ts'
import { openTalkLog, type TalkNote } from './log.ts'
import { macOpener } from './open.ts'
import { nearVoice } from './near-voice.ts'
import { checkHost, voiceFor } from './voice.ts'
import { voiceModel, type VoiceModel } from './voice-model.ts'
import { neverQuiet, voiceTold, voices } from './voices.ts'
import { spokenPart } from '../../core/owner-voice.ts'

export type TalkSettings = { talk: NonNullable<Config['talk']>; name: string; claudeToken?: string }
type Options = { room: string; ask: AskHub; settings: () => TalkSettings; lostMs?: number; newsMs?: number; model?: VoiceModel; open?: (key: string, note: (text: string) => void, log: TalkNote, onComputer: true | undefined) => Promise<Parts> }

const LONGEST_CLIP = 62 * MIC_RATE * 2
const CLAUDE_ENV = ['HOME', 'USER', 'LANG', 'TMPDIR', 'CLAUDE_CONFIG_DIR']
const LOST_WINDOW_MS = 30_000
const NEWS_WAIT_MS = 25_000
const VOICE_RATE = 24_000
const SAMPLE = 'Hi there. This is how I sound when we talk.'
const MINUTE_MS = 60_000
const LOGS_OPEN = 5

function talkParts(o: Options) {
  const ears = earKeeper((language, quit, note) => openEar(o.room, language, quit, note))
  const caps = new Map<number, ReturnType<typeof hourCap>>(), samples = new Map<string, Buffer>()
  let quit = new AbortController()
  let waiting = new AbortController()
  const near = nearVoice(o.room), spoken = voices((pick, note) => voiceFor(pick, { room: o.room, near, quit: quit.signal, note })), model = o.model ?? voiceModel(o.room), known = knownVoices(o.room, model)
  const close = () => { quit.abort(); quit = new AbortController(); ears.close(); spoken.close(); model.close() }

  async function wake(talk: TalkSettings['talk'], note: (text: string) => void) {
    const [heard, voice] = await Promise.allSettled([ears.open(talk.language, note, waiting.signal), untilStopped(spoken.forCall(talkVoice(talk), note), waiting.signal)])
    if (heard.status === 'rejected') throw heard.reason
    if (voice.status === 'rejected') throw voice.reason
    return heard.value
  }

  const speakAs = (talk: TalkSettings['talk'], log: TalkNote) => {
    const spokenBy = voiceTold(log)
    return (text: string, signal: AbortSignal, changed?: (why: string) => void) => {
      const { language: _, ...now } = o.settings().talk
      const pick = talkVoice({ ...now, ...talk.language && { language: talk.language } })
      return spoken.speak(text, signal, pick, voice => spokenBy(voice, pick, changed))
    }
  }

  async function sample(voice: TalkVoice): Promise<Buffer> {
    mkdirSync(o.room, { recursive: true, mode: 0o700 })
    const { talk } = o.settings(), pick = talkVoice({ ...talk, voice, ...!isMacVoice(voice) && { language: 'en' } })
    if (!isMacVoice(voice) && !pick.host) throw new Error('Add a voice computer in Settings to hear this voice.')
    const name = JSON.stringify(pick), had = samples.get(name)
    if (had) return had
    const from = await spoken.wake(pick)
    if (!from.alive()) throw new Error(`${pick.host} is not answering. Check that it is on.`)
    const parts: Buffer[] = []
    for await (const pcm of pick.host ? neverQuiet(from, { text: SAMPLE, signal: quit.signal, pick }) : from.speak(SAMPLE, quit.signal, pick)) parts.push(pcm)
    const made = wav(Buffer.concat(parts), VOICE_RATE)
    if (!isMacVoice(voice)) samples.set(name, made)
    return made
  }

  async function open(key: string, note: (text: string) => void, log: TalkNote, onComputer: true | undefined): Promise<Parts> {
    mkdirSync(o.room, { recursive: true, mode: 0o700 })
    const { talk, name, claudeToken } = o.settings()
    if (talk.on === false) throw new Error('Voice is off. Turn it on in Settings.')
    near.fetch()
    known.wake().catch((e: Error) => { log('voice check failed', { why: e.message }); note('Kage cannot tell voices apart now, so it listens to everyone') })
    const opening = [openDesk(o.ask, key, onComputer), o.ask<{ owner?: { name?: string | null }; profile?: TalkFact[] }>({ type: 'settings' }), wake(talk, note)] as const
    await Promise.allSettled(opening)
    const [desk, profile, ear] = await Promise.all(opening)
    const perHour = talk.perHour ?? TALK_DEFAULTS.perHour
    const cap = caps.get(perHour) ?? hourCap(perHour)
    caps.set(perHour, cap)
    const env = { ...Object.fromEntries(CLAUDE_ENV.flatMap(k => process.env[k] ? [[k, process.env[k]]] : [])), PATH: `${process.env.PATH ?? ''}:${process.env.HOME}/.local/bin:/opt/homebrew/bin:/usr/local/bin`, ...claudeToken && { CLAUDE_CODE_OAUTH_TOKEN: claudeToken } }
    return { ...process.platform === 'darwin' && { open: macOpener() }, hear: ear.hear, whose: known.whose, speak: speakAs(talk, log), desk, cap, brain: openBrain({ cwd: o.room, model: () => o.settings().talk.model ?? TALK_DEFAULTS.model, system: persona(name, { owner: profile.owner?.name ?? undefined, language: talk.language, facts: profile.profile }), env }) }
  }
  return { open, close, sample, known, stopWaiting() { waiting.abort(); waiting = new AbortController() } }
}

const whyOf = (e: unknown) => {
  const why = e instanceof Error ? e.message : String(e)
  return HUB_GONE.has(why) ? 'Kage is not running. Press Start Kage in the main chat.' : why
}
const toldByStart = () => undefined

function windowWatch(o: { live: () => boolean; lostMs: number; lost: () => void }) {
  let timer: ReturnType<typeof setTimeout> | undefined, held = 0
  return {
    clear: () => clearTimeout(timer),
    hold(res: ServerResponse): AbortSignal {
      const gone = new AbortController()
      clearTimeout(timer)
      held++
      res.on('close', () => {
        gone.abort()
        if (--held || !o.live()) return
        timer = setTimeout(o.lost, o.lostMs)
        timer.unref()
      })
      return gone.signal
    },
  }
}

function idleClose(waitMs: () => number, close: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const stop = () => clearTimeout(timer)
  return { stop, soon() { stop(); timer = setTimeout(close, waitMs()); timer.unref() } }
}

async function sendVoices(res: ServerResponse, answer: () => Promise<object>) {
  try { sendJson(res, JSON.stringify(await answer())) } catch (e) {
    console.error('kage talk: voice check failed:', e)
    res.writeHead(422, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify({ error: whyOf(e) }))
  }
}

async function sendSample(res: ServerResponse, make: () => Promise<Buffer>) {
  try {
    const clip = await make()
    res.writeHead(200, { 'content-type': 'audio/wav', 'cache-control': 'no-store' }).end(clip)
  } catch (e) {
    console.error('kage talk: sample failed:', e)
    res.writeHead(502, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify({ error: whyOf(e) }))
  }
}

function noteOf(step: TalkStep, to: () => TalkNote | undefined) {
  let sounded = false
  return {
    clip: (clip: Buffer, cut: string) => to()?.('clip', { seconds: Number((clip.length / 2 / MIC_RATE).toFixed(1)), ...cut && { cut } }),
    event(e: TalkEvent) {
      if ('end' in e || 'news' in e) return
      if (!('pcm' in e)) { to()?.(Object.keys(e)[0]!, { step, ...e }); return }
      if (!sounded) to()?.('sound', { step })
      sounded = true
    },
  }
}

const sendJson = (res: ServerResponse, body: string) => res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(body)

function tellPage(res: ServerResponse, step: TalkStep, to: () => TalkNote | undefined) {
  res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
  const note = noteOf(step, to)
  return { clip: note.clip, event: (e: TalkEvent) => { note.event(e); if (!res.writableEnded && !res.destroyed) res.write(`${JSON.stringify(e)}\n`) } }
}

async function toTheEnd(step: TalkStep, going: Promise<void>, tell: (e: TalkEvent) => void, gone: AbortSignal) {
  try { await going } catch (e) {
    if (!gone.aborted) { console.error(`kage talk: ${step} failed:`, e); tell({ error: whyOf(e) }) }
  }
  tell({ end: true })
}

type Live = { id: string; onComputer?: true; line?: ReturnType<typeof talkLine>; note: TalkNote }

function talkLogs(room: string) {
  const open = new Map<string, TalkNote>()
  return {
    of: (id: string) => () => open.get(id),
    start(id: string, chat: string, onComputer: true | undefined): Live {
      const note = openTalkLog(join(room, 'log'), id)
      open.set(id, note)
      for (const old of [...open.keys()].slice(0, -LOGS_OPEN)) open.delete(old)
      note('start', { chat })
      return { id, note, ...onComputer && { onComputer } }
    },
  }
}

export function appTalk(o: Options) {
  const parts = talkParts(o), open = o.open ?? parts.open, logs = talkLogs(o.room)
  let live: Live | undefined
  let opening: Promise<unknown> = Promise.resolve()

  const idle = idleClose(() => (o.settings().talk.keepWarm ?? TALK_DEFAULTS.keepWarm) * MINUTE_MS, parts.close)
  const page = windowWatch({ live: () => live !== undefined, lostMs: o.lostMs ?? LOST_WINDOW_MS, lost: () => end('window lost') })

  function end(why: string) {
    page.clear()
    live?.note('end', { why })
    live?.line?.end()
    live = undefined
    parts.stopWaiting()
    idle.soon()
  }

  async function begin({ id, key, onComputer }: { id: string; key: string; onComputer: true | undefined }, tell: (e: TalkEvent) => void, signal: AbortSignal) {
    end('another talk started')
    const mine = logs.start(id, key, onComputer)
    live = mine
    const opened = opening.then(() => {
      if (live !== mine || signal.aborted) return
      idle.stop()
      return open(key, note => tell({ note }), mine.note, onComputer)
    })
    opening = opened.catch(toldByStart)
    const made = await opened.then(p => p && talkLine(p, mine.note), (e: unknown) => { if (live === mine) end('did not start'); throw e })
    if (!made) return
    if (live !== mine || signal.aborted) { made.end(); if (live === mine) end('page left'); return }
    mine.line = made
    return made.start(tell, signal)
  }

  async function run({ step, params, onComputer }: { step: 'start' | 'turn' | 'news'; params: URLSearchParams; onComputer: true | undefined }, body: Buffer, tell: (e: TalkEvent) => void, signal: AbortSignal) {
    const id = params.get('talk')!
    if (step === 'start') return begin({ id, key: params.get('key')!, onComputer }, tell, signal)
    if (!live?.line || live.id !== id || live.onComputer !== onComputer) return tell({ gone: 'This talk ended. Another window may have started one, or Kage restarted.' })
    return step === 'turn' ? live.line.turn(body, params.get('cut') ?? '', tell, signal, spokenPart(body, params.get('spoken'))) : live.line.news(tell, signal, o.newsMs ?? NEWS_WAIT_MS)
  }

  async function handle(req: IncomingMessage, res: ServerResponse, step: TalkStep, params: URLSearchParams, onComputer: true | undefined) {
    const body = await readBody(req, LONGEST_CLIP)
    if (res.destroyed) return
    if (step === 'check') return sendJson(res, JSON.stringify(await checkHost(params.get('host')!, o.settings().talk.folder)))
    if (step === 'sample') { await sendSample(res, () => parts.sample(params.get('voice') as TalkVoice)); if (!live) idle.soon(); return }
    if (isVoiceStep(step)) { await sendVoices(res, async () => { if (!body) throw new Error('That was longer than a minute. Read the three sentences once.'); return parts.known.step(step, params, body) }); if (!live) idle.soon(); return }
    const talk = params.get('talk')!, note = logs.of(talk)
    if (step === 'mark') note()?.(params.get('what')!, { ms: Number(params.get('ms')) })
    if (step === 'end' && live?.id === talk) end('page ended it')
    if (step === 'end' || step === 'mark') return sendJson(res, '{}')
    if (step === 'turn' && (!body?.length || body.length % 2)) return res.writeHead(400, { 'content-type': 'application/json' }).end('{"error":"that is not a clip of speech"}')
    const gone = page.hold(res), tell = tellPage(res, step, note)
    if (step === 'turn') tell.clip(body!, params.get('cut') ?? '')
    await toTheEnd(step, run({ step, params, onComputer }, body ?? Buffer.alloc(0), tell.event, gone), tell.event, gone)
    res.end()
  }
  const stop = (id: string) => { if (live?.id === id) end('session ended') }
  return { handle, stop, talking: () => live !== undefined, close: () => { end('app closed'); idle.stop(); parts.close() } }
}
