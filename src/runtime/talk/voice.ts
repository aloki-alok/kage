import { execFile, spawn } from 'node:child_process'
import { readFile, rm } from 'node:fs/promises'
import { request, type IncomingMessage } from 'node:http'
import { createServer, type AddressInfo } from 'node:net'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'
import { pcmIn, sentenceLocale, type VoicePick } from '../../core/talk.ts'
import { TALK_DEFAULTS } from '../../core/talk-options.ts'
import type { NearVoice } from './near-voice.ts'
import { quickVoice } from './quick-voice.ts'

export type Voice = { speak: (text: string, signal: AbortSignal, pick: VoicePick) => AsyncIterable<Buffer>; alive: () => boolean; close: () => void }

const run = promisify(execFile)
const REMOTE_PORT = 8801
const WAKE_MS = 90_000

export function sayVoice(list: string, language: string | undefined): string | undefined {
  const locale = language?.replace('-', '_') ?? 'en', tongue = locale.split('_')[0]!
  if (tongue === 'en') return undefined
  const voices = [...list.matchAll(/^(.+?)\s+([a-z]{2,3}_[A-Z0-9]{2,3})\s+#/gm)].map(([, name, speaks]) => ({ name: name!, speaks: speaks! })).filter(v => v.speaks.startsWith(`${tongue}_`))
  const rank = (v: { name: string; speaks: string }) => Number(v.speaks !== locale) * 2 + Number(v.name.includes('('))
  return voices.toSorted((a, b) => rank(a) - rank(b))[0]?.name
}

type Near = Pick<NearVoice, 'warm' | 'say' | 'close'>
const isEnglish = (locale = 'en') => /^en([-_]|$)/.test(locale)

function macVoice(room: string, near: Near, locale: string | undefined): Voice {
  let list: Promise<string> | undefined
  const listed = () => list ??= run('/usr/bin/say', ['-v', '?']).then(r => r.stdout, () => '')
  void near.warm(sentenceLocale('', locale))
  const speakIn = quickVoice({ good: near.say, backup: builtIn }), speak = (text: string, signal: AbortSignal, pick: VoicePick) => speakIn(text, signal, sentenceLocale(text, pick.locale), pick.host === undefined ? pick.style : undefined)
  async function builtIn(text: string, signal: AbortSignal, locale: string | undefined) {
    const named = isEnglish(locale) ? undefined : sayVoice(await listed(), locale)
    const file = `${room}/say-${crypto.randomUUID()}.wav`
    try {
      const saying = run('/usr/bin/say', [...named ? ['-v', named] : [], '--file-format=WAVE', '--data-format=LEI16@24000', '-o', file, '-f', '-'], { signal })
      saying.child.stdin?.end(text)
      await saying
      return pcmIn(await readFile(file))
    } finally { await rm(file, { force: true }) }
  }
  return { speak, alive: () => true, close: near.close }
}

const SSH_LOST = 255
const askSsh = (host: string, command: string) => run('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8', '--', host, command], { timeout: 15_000 })

export async function checkHost(host: string, folder: string = TALK_DEFAULTS.folder, ask: (host: string, command: string) => Promise<unknown> = askSsh): Promise<{ ready: boolean; why?: string }> {
  try { await ask(host, `test -x ${folder}/start`); return { ready: true } } catch (e) {
    const code = e instanceof Error && 'code' in e ? e.code : undefined
    return { ready: false, why: code === 1 ? `${host} answers, but the voice is not installed in ${folder}.` : code === SSH_LOST ? `Kage cannot sign in to ${host}. Check that it is on and that ssh ${host} works without a password.` : `${host} did not answer in time.` }
  }
}

const freePort = () => new Promise<number>((done, fail) => {
  const probe = createServer()
  probe.once('error', fail)
  probe.listen(0, '127.0.0.1', () => { const { port } = probe.address() as AddressInfo; probe.close(() => done(port)) })
})

const posted = (port: number, body: object, signal: AbortSignal) => new Promise<IncomingMessage>((done, fail) => {
  request({ host: '127.0.0.1', port, method: 'POST', agent: false, signal }, done).on('error', fail).end(JSON.stringify(body))
})

async function hostVoice(host: string, folder: string, quit: AbortSignal): Promise<Voice> {
  const lost = `${host} is not answering. Check that it is on, or pick the Mac voice in Settings.`
  await run('scp', ['-q', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8', '--', `${import.meta.dirname}/voice.py`, `${host}:${folder}/voice.py`], { signal: quit }).catch((e: Error) => { console.error('kage talk:', e.message); throw new Error(lost) })
  const port = await freePort()
  const p = spawn('ssh', ['-tt', '-o', 'BatchMode=yes', '-o', 'ExitOnForwardFailure=yes', '-o', 'ServerAliveInterval=10', '-L', `127.0.0.1:${port}:127.0.0.1:${REMOTE_PORT}`, '--', host, `cd ${folder} && exec ./start voice.py`], { stdio: ['pipe', 'pipe', 'inherit'], signal: quit })
  let gone = false
  const tail: string[] = []
  await new Promise<void>((ready, failed) => {
    const timer = setTimeout(() => { p.kill(); failed(new Error(`${host} did not start the voice in 90 seconds.`)) }, WAKE_MS)
    createInterface({ input: p.stdout }).on('line', l => {
      tail.push(l)
      if (tail.length > 5) tail.shift()
      if (l.includes('VOICE READY')) { clearTimeout(timer); ready() }
    })
    const stopped = () => { gone = true; clearTimeout(timer); console.error(`kage talk: the voice on ${host} stopped: ${tail.join(' ')}`); failed(new Error(`The voice on ${host} did not start. Pick the Mac voice in Settings, or run kage logs.`)) }
    p.on('error', stopped)
    p.on('close', stopped)
  })
  async function* speak(text: string, signal: AbortSignal, pick: VoicePick) {
    if (!pick.host) throw new Error('This voice needs a speaker.')
    const r = await posted(port, { text, speaker: pick.speaker, language: pick.language }, signal).catch((e: Error) => { throw signal.aborted ? e : new Error(lost) })
    if (r.statusCode !== 200) { r.resume(); throw new Error(`The voice on ${host} answered with error ${r.statusCode}.`) }
    let odd = Buffer.alloc(0), sounded = false
    for await (const c of r as AsyncIterable<Buffer>) {
      const all = Buffer.concat([odd, c]), even = all.length & ~1
      odd = all.subarray(even)
      if (!even) continue
      sounded = true
      yield all.subarray(0, even)
    }
    if (!sounded) throw new Error(`The voice on ${host} made no sound.`)
  }
  return { speak, alive: () => !gone, close: () => { p.kill() } }
}

type Waking = { room: string; near: Near; quit: AbortSignal; note: (text: string) => void; wake?: typeof hostVoice }

export async function voiceFor(pick: VoicePick, { room, near, quit, note, wake = hostVoice }: Waking): Promise<Voice> {
  if (!pick.host) return macVoice(room, near, pick.locale)
  note(`Waking the voice on ${pick.host}`)
  try { return await wake(pick.host, pick.folder, quit) } catch (e) {
    if (quit.aborted) throw e
    note(`No voice from ${pick.host}, so the Mac voice speaks`)
    return { speak: () => { throw new Error(`${pick.host} is not answering.`) }, alive: () => false, close: () => {} }
  }
}
