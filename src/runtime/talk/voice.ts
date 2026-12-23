import { execFile, spawn } from 'node:child_process'
import { readFile, rm } from 'node:fs/promises'
import { createServer, type AddressInfo } from 'node:net'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'
import { TALK_HOME, pcmIn } from '../../core/talk.ts'

export type Voice = { speak: (text: string, signal: AbortSignal) => AsyncIterable<Buffer>; alive: () => boolean; close: () => void }

const run = promisify(execFile)
const REMOTE_PORT = 8801
const WAKE_MS = 90_000

function macVoice(room: string): Voice {
  let count = 0
  async function* speak(text: string, signal: AbortSignal) {
    const file = `${room}/say-${count++}.wav`
    try {
      const saying = run('/usr/bin/say', ['--file-format=WAVE', '--data-format=LEI16@24000', '-o', file, '-f', '-'], { signal })
      saying.child.stdin?.end(text)
      await saying
      yield pcmIn(await readFile(file))
    } finally { await rm(file, { force: true }) }
  }
  return { speak, alive: () => true, close: () => {} }
}

const SSH_LOST = 255
const askSsh = (host: string, command: string) => run('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8', '--', host, command], { timeout: 15_000 })

export async function checkHost(host: string, folder = TALK_HOME, ask: (host: string, command: string) => Promise<unknown> = askSsh): Promise<{ ready: boolean; why?: string }> {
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

async function hostVoice(host: string, folder: string, speaker: string, quit: AbortSignal): Promise<Voice> {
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
  async function* speak(text: string, signal: AbortSignal) {
    const r = await fetch(`http://127.0.0.1:${port}/`, { method: 'POST', body: JSON.stringify({ text, speaker }), signal })
      .catch((e: Error) => { throw signal.aborted ? e : new Error(lost) })
    if (!r.ok || !r.body) throw new Error(`The voice on ${host} answered with error ${r.status}.`)
    let odd = Buffer.alloc(0)
    for await (const c of r.body) {
      const all = Buffer.concat([odd, c]), even = all.length & ~1
      odd = all.subarray(even)
      if (even) yield all.subarray(0, even)
    }
  }
  return { speak, alive: () => !gone, close: () => { p.kill() } }
}

type Pick = { host?: undefined } | { host: string; folder: string; speaker: string }
type Waking = { room: string; quit: AbortSignal; note: (text: string) => void; wake?: typeof hostVoice }

export async function voiceFor(pick: Pick, { room, quit, note, wake = hostVoice }: Waking): Promise<Voice> {
  if (!pick.host) return macVoice(room)
  note(`Waking the voice on ${pick.host}`)
  try { return await wake(pick.host, pick.folder, pick.speaker, quit) } catch (e) {
    if (quit.aborted) throw e
    note(`No voice from ${pick.host}, so this talk uses the Mac voice`)
    return { ...macVoice(room), alive: () => false }
  }
}
