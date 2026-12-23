import { mkdirSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { hourCap, readBody } from '../../connectors/webhook.ts'
import type { Config } from '../../core/config.ts'
import { persona, talkMode, talkVoice, type TalkEvent, type TalkStep } from '../../core/talk.ts'
import { HUB_GONE } from '../hub-client.ts'
import { openBrain } from './brain.ts'
import { openDesk, type AskHub } from './desk.ts'
import { MIC_RATE, openEar } from './ear.ts'
import { talkLine, type Parts } from './line.ts'
import { checkHost, voiceFor, type Voice } from './voice.ts'

export type TalkSettings = { talk: NonNullable<Config['talk']>; name: string; claudeToken?: string }
type Options = { room: string; ask: AskHub; settings: () => TalkSettings; lostMs?: number; newsMs?: number; open?: (key: string, note: (text: string) => void) => Promise<Parts> }

const LONGEST_CLIP = 62 * MIC_RATE * 2
const CLAUDE_ENV = ['HOME', 'USER', 'LANG', 'TMPDIR', 'CLAUDE_CONFIG_DIR']
const LOST_WINDOW_MS = 30_000
const NEWS_WAIT_MS = 25_000
const KEEP_WARM_MS = 10 * 60_000

function talkParts(o: Options) {
  let ear: Awaited<ReturnType<typeof openEar>> | undefined
  let voice: { made: string; is: Voice } | undefined
  const caps = new Map<number, ReturnType<typeof hourCap>>()
  let quit = new AbortController()
  const close = () => { quit.abort(); quit = new AbortController(); ear?.close(); voice?.is.close(); ear = undefined; voice = undefined }

  async function wake(talk: TalkSettings['talk'], note: (text: string) => void) {
    const pick = talkVoice(talk), made = JSON.stringify(pick)
    if (voice && (voice.made !== made || !voice.is.alive())) { voice.is.close(); voice = undefined }
    if (ear && !ear.alive()) ear = undefined
    const [heard, spoken] = await Promise.allSettled([ear ?? openEar(o.room, talk.language, quit.signal), voice?.is ?? voiceFor(pick, { room: o.room, quit: quit.signal, note })])
    if (heard.status === 'fulfilled') ear = heard.value
    if (spoken.status === 'fulfilled') voice = { made, is: spoken.value }
    if (heard.status === 'rejected') throw heard.reason
    if (spoken.status === 'rejected') throw spoken.reason
    return { ear: heard.value, voice: spoken.value }
  }

  async function open(key: string, note: (text: string) => void): Promise<Parts> {
    mkdirSync(o.room, { recursive: true, mode: 0o700 })
    const { talk, name, claudeToken } = o.settings()
    if (talk.on === false) throw new Error('Voice is off. Turn it on in Settings.')
    const opening = [openDesk(o.ask, key), o.ask<{ owner?: { name?: string | null } }>({ type: 'settings' }), wake(talk, note)] as const
    await Promise.allSettled(opening)
    const [desk, profile, parts] = await Promise.all(opening)
    const perHour = talk.perHour ?? 300
    const cap = caps.get(perHour) ?? hourCap(perHour)
    caps.set(perHour, cap)
    const env = { ...Object.fromEntries(CLAUDE_ENV.flatMap(k => process.env[k] ? [[k, process.env[k]]] : [])), PATH: `${process.env.PATH ?? ''}:${process.env.HOME}/.local/bin:/opt/homebrew/bin:/usr/local/bin`, ...claudeToken && { CLAUDE_CODE_OAUTH_TOKEN: claudeToken } }
    return { hear: parts.ear.hear, speak: parts.voice.speak, desk, cap, brain: openBrain({ cwd: o.room, mode: () => talkMode(o.settings().talk), system: persona(name, profile.owner?.name ?? undefined), env }) }
  }
  return { open, close }
}

const whyOf = (e: unknown) => {
  const why = e instanceof Error ? e.message : String(e)
  return HUB_GONE.has(why) ? 'Kage is not running. Start it with kage start.' : why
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

export function appTalk(o: Options) {
  const parts = talkParts(o), open = o.open ?? parts.open
  let live: { id: string; line?: ReturnType<typeof talkLine> } | undefined
  let cooling: ReturnType<typeof setTimeout> | undefined
  let opening: Promise<unknown> = Promise.resolve()

  const page = windowWatch({ live: () => live !== undefined, lostMs: o.lostMs ?? LOST_WINDOW_MS, lost: () => end() })

  function end() {
    page.clear()
    live?.line?.end()
    live = undefined
    clearTimeout(cooling)
    cooling = setTimeout(parts.close, KEEP_WARM_MS)
    cooling.unref()
  }

  async function begin(id: string, key: string, tell: (e: TalkEvent) => void, signal: AbortSignal) {
    end()
    const mine: NonNullable<typeof live> = { id }
    live = mine
    const opened = opening.then(() => {
      if (live !== mine || signal.aborted) return
      clearTimeout(cooling)
      return open(key, note => tell({ note }))
    })
    opening = opened.catch(toldByStart)
    const made = await opened.then(p => p && talkLine(p), (e: unknown) => { if (live === mine) end(); throw e })
    if (!made) return
    if (live !== mine || signal.aborted) { made.end(); if (live === mine) end(); return }
    mine.line = made
    return made.start(tell, signal)
  }

  async function run(step: Exclude<TalkStep, 'end' | 'check'>, params: URLSearchParams, body: Buffer, tell: (e: TalkEvent) => void, signal: AbortSignal) {
    const id = params.get('talk')!
    if (step === 'start') return begin(id, params.get('key')!, tell, signal)
    if (!live?.line || live.id !== id) return tell({ gone: 'This talk ended. Another window may have started one, or Kage restarted.' })
    return step === 'turn' ? live.line.turn(body, params.get('cut') ?? '', tell, signal) : live.line.news(tell, signal, o.newsMs ?? NEWS_WAIT_MS)
  }

  async function handle(req: IncomingMessage, res: ServerResponse, step: TalkStep, params: URLSearchParams) {
    const body = await readBody(req, LONGEST_CLIP)
    if (step === 'check') return res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(await checkHost(params.get('host')!, o.settings().talk.folder)))
    if (step === 'end') { if (live?.id === params.get('talk')) end(); return res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end('{}') }
    if (step === 'turn' && (!body?.length || body.length % 2)) return res.writeHead(400, { 'content-type': 'application/json' }).end('{"error":"that is not a clip of speech"}')
    const gone = page.hold(res)
    res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
    const tell = (e: TalkEvent) => { if (!res.writableEnded && !res.destroyed) res.write(`${JSON.stringify(e)}\n`) }
    try { await run(step, params, body ?? Buffer.alloc(0), tell, gone) } catch (e) {
      if (!gone.aborted) { console.error(`kage talk: ${step} failed:`, e); tell({ error: whyOf(e) }) }
    }
    tell({ end: true })
    res.end()
  }
  return { handle, close: () => { end(); clearTimeout(cooling); parts.close() } }
}
