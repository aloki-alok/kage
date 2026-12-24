import { execFile, spawn } from 'node:child_process'
import { existsSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'
import { wav } from '../../core/talk.ts'
import { field, parsed } from './json.ts'

const SOURCE = `${import.meta.dirname}/ear.swift`
export const MIC_RATE = 16_000

const SLOW_MS = 4_000
const GIVE_UP_MS = 60_000
const NOT_HERE_YET = 'This Mac has not finished downloading that language from Apple. Check the internet, then try again in a few minutes, or pick another language in Settings.'

export async function firstWords<T>(ready: Promise<T>, note: (text: string) => void, { slowMs = SLOW_MS, giveUpMs = GIVE_UP_MS } = {}): Promise<T> {
  const slow = setTimeout(() => note('Downloading this language from Apple. Only the first time is slow'), slowMs)
  let late: ReturnType<typeof setTimeout> | undefined
  const tooLate = new Promise<never>((_, fail) => { late = setTimeout(() => fail(new Error(NOT_HERE_YET)), giveUpMs) })
  try { return await Promise.race([ready, tooLate]) } catch (e) {
    throw e instanceof Error && e.message.includes('asset unavailable') ? new Error(NOT_HERE_YET) : e
  } finally { clearTimeout(slow); clearTimeout(late) }
}

const shownToCaller = () => undefined

async function build(binary: string) {
  if (existsSync(binary) && statSync(binary).mtimeMs >= statSync(SOURCE).mtimeMs) return
  await promisify(execFile)('swiftc', ['-O', SOURCE, '-o', binary]).catch((e: Error) => {
    console.error('kage talk: could not build the speech reader:', e.message)
    throw new Error('Voice needs macOS 26 or later and the Xcode command line tools. Run xcode-select --install, then try again.')
  })
}

export async function openEar(room: string, language: string | undefined, quit: AbortSignal, note: (text: string) => void) {
  if (process.platform !== 'darwin') throw new Error('Voice works on a Mac only for now.')
  const binary = `${room}/ear`, clip = `${room}/clip-${crypto.randomUUID()}.wav`
  await build(binary)
  const p = spawn(binary, language ? [language] : [], { stdio: ['pipe', 'pipe', 'inherit'], signal: quit })
  const waiting: ((line: string) => void)[] = []
  let gone = false
  const fail = () => { gone = true; for (const w of waiting.splice(0)) w('{"error":"the speech reader stopped"}') }
  createInterface({ input: p.stdout }).on('line', l => waiting.shift()?.(l))
  p.on('error', fail)
  p.on('close', fail)
  p.stdin.on('error', fail)
  let last: Promise<unknown> = Promise.resolve()

  async function listenTo(pcm: Buffer) {
    if (gone) throw new Error('The speech reader stopped. End the talk and start again.')
    writeFileSync(clip, wav(pcm, MIC_RATE), { mode: 0o600 })
    const line = await new Promise<string>(r => { waiting.push(r); p.stdin.write(`${clip}\n`) }).finally(() => unlinkSync(clip))
    const reply = parsed(line), text = field(reply, 'text')
    if (typeof text !== 'string') throw new Error(`I could not turn your speech into text: ${String(field(reply, 'error'))}`)
    return text.trim()
  }
  const hear = (pcm: Buffer) => {
    const turn = last.then(() => listenTo(pcm))
    last = turn.catch(shownToCaller)
    return turn
  }
  await firstWords(hear(Buffer.alloc(MIC_RATE * 2)), note).catch((e: unknown) => { p.kill(); throw e })
  return { hear, alive: () => !gone, close: () => { p.kill() } }
}
