import { fork, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export type VoiceModel = { voiceOf: (pcm: Int16Array) => Promise<number[]>; ready: () => Promise<void>; awake: () => boolean; close: () => void }
type Reply = { ready?: true; id?: number; voice?: number[]; error?: string }
type Waiting = { done: (voice: number[]) => void; fail: (e: Error) => void }

const MODEL = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx'
const SHA256 = '98daf9bcf1c8abf3db374fec4c27a5eda7c58705bb3f180d057b085a72a88bb5'
const DOWNLOAD_MS = 120_000
const LOAD_MS = 20_000
const ASK_MS = 3_000
const NOT_FETCHED = 'The voice check could not be downloaded. Check the internet, then try again.'
const shownToCaller = () => undefined
const GONE = 'The voice check stopped. Try again.'

const isIntact = (bytes: Buffer, sha256: string) => createHash('sha256').update(bytes).digest('hex') === sha256

async function download(get: typeof fetch): Promise<Buffer> {
  try {
    const res = await get(MODEL, { signal: AbortSignal.timeout(DOWNLOAD_MS) })
    if (!res.ok) throw new Error(`the download answered ${res.status}`)
    return Buffer.from(await res.arrayBuffer())
  } catch (e) { throw new Error(NOT_FETCHED, { cause: e }) }
}

export async function fetchModel(room: string, get: typeof fetch = fetch, sha256 = SHA256): Promise<string> {
  const file = join(room, 'voice-check.onnx'), part = `${file}.${process.pid}.part`
  if (existsSync(file) && isIntact(readFileSync(file), sha256)) return file
  mkdirSync(room, { recursive: true, mode: 0o700 })
  const bytes = await download(get)
  if (!isIntact(bytes, sha256)) throw new Error('The voice check that arrived was damaged. Try again.')
  try { writeFileSync(part, bytes, { mode: 0o600 }); renameSync(part, file) } finally { rmSync(part, { force: true }) }
  return file
}

type Limits = { program: string; loadMs: number; askMs: number }

function started(file: string, { program, loadMs, askMs }: Limits, gone: () => void) {
  const waiting = new Map<number, Waiting>(), child: ChildProcess = fork(program, [file], { serialization: 'advanced', stdio: ['ignore', 'ignore', 'inherit', 'ipc'] })
  let last = 0, awake = false
  const up = Promise.withResolvers<void>()
  up.promise.catch(shownToCaller)
  const stopped = () => { awake = false; clearTimeout(slow); gone(); up.reject(new Error(GONE)); for (const w of waiting.values()) w.fail(new Error(GONE)); waiting.clear() }
  const stop = () => { stopped(); child.kill('SIGKILL') }
  const slow = setTimeout(stop, loadMs)
  child.on('error', stopped)
  child.on('exit', stopped)
  child.on('message', ({ ready, id, voice, error }: Reply) => {
    if (ready) { awake = true; clearTimeout(slow); return up.resolve() }
    const mine = waiting.get(id!)
    waiting.delete(id!)
    if (voice) mine?.done(voice)
    else mine?.fail(new Error(error ?? GONE))
  })
  return {
    up: up.promise,
    stop,
    awake: () => awake,
    async ask(samples: Float32Array) {
      await up.promise
      const late = setTimeout(stop, askMs)
      try { return await new Promise<number[]>((done, fail) => { const id = ++last; waiting.set(id, { done, fail }); child.send({ id, samples }) }) } finally { clearTimeout(late) }
    },
  }
}

export function voiceModel(room: string, { fetched = () => fetchModel(room), program = join(import.meta.dirname, 'voice-print.ts'), loadMs = LOAD_MS, askMs = ASK_MS }: Partial<Limits> & { fetched?: () => Promise<string> } = {}): VoiceModel {
  type Running = ReturnType<typeof started>
  let opening: Promise<Running> | undefined, running: Running | undefined
  function open() {
    if (opening) return opening
    const forget = () => { if (opening === mine) opening = running = undefined }
    const mine: Promise<Running> = fetched().then(file => {
      const next = started(file, { program, loadMs, askMs }, forget)
      if (opening === mine) running = next
      return next
    }).catch((e: unknown) => { forget(); throw e })
    return opening = mine
  }
  return {
    ready: async () => (await open()).up,
    awake: () => running?.awake() ?? false,
    voiceOf: async pcm => (await open()).ask(Float32Array.from(pcm, v => v / 32_768)),
    close() { const last = opening; opening = running = undefined; void last?.then(r => r.stop(), shownToCaller) },
  }
}
