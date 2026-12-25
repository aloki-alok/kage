import { fork, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export type VoiceModel = { voiceOf: (pcm: Int16Array) => Promise<number[]>; ready: () => Promise<void>; close: () => void }
type Reply = { ready?: true; id?: number; voice?: number[]; error?: string }
type Waiting = { done: (voice: number[]) => void; fail: (e: Error) => void }

const MODEL = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx'
const SHA256 = '98daf9bcf1c8abf3db374fec4c27a5eda7c58705bb3f180d057b085a72a88bb5'
const DOWNLOAD_MS = 120_000
const NOT_FETCHED = 'The voice check could not be downloaded. Check the internet, then try again.'
const shownToCaller = () => undefined
const GONE = 'The voice check stopped. Try again.'

export async function fetchModel(room: string, get: typeof fetch = fetch, sha256 = SHA256): Promise<string> {
  const file = join(room, 'voice-check.onnx'), part = `${file}.${process.pid}.part`
  if (existsSync(file)) return file
  mkdirSync(room, { recursive: true, mode: 0o700 })
  const res = await get(MODEL, { signal: AbortSignal.timeout(DOWNLOAD_MS) }).catch((e: unknown) => { throw new Error(NOT_FETCHED, { cause: e }) })
  if (!res.ok) throw new Error(NOT_FETCHED)
  const bytes = Buffer.from(await res.arrayBuffer())
  if (createHash('sha256').update(bytes).digest('hex') !== sha256) throw new Error('The voice check that arrived was damaged. Try again.')
  try { writeFileSync(part, bytes, { mode: 0o600 }); renameSync(part, file) } finally { rmSync(part, { force: true }) }
  return file
}

function started(file: string, gone: () => void) {
  const waiting = new Map<number, Waiting>(), child: ChildProcess = fork(join(import.meta.dirname, 'voice-print.ts'), [file], { serialization: 'advanced', stdio: ['ignore', 'ignore', 'inherit', 'ipc'] })
  let last = 0
  const up = Promise.withResolvers<void>()
  up.promise.catch(shownToCaller)
  const stopped = () => { gone(); up.reject(new Error(GONE)); for (const w of waiting.values()) w.fail(new Error(GONE)); waiting.clear() }
  child.on('error', stopped)
  child.on('exit', stopped)
  child.on('message', ({ ready, id, voice, error }: Reply) => {
    if (ready) return up.resolve()
    const mine = waiting.get(id!)
    waiting.delete(id!)
    if (voice) mine?.done(voice)
    else mine?.fail(new Error(error ?? GONE))
  })
  return {
    up: up.promise,
    stop: () => { child.kill() },
    async ask(samples: Float32Array) {
      await up.promise
      return new Promise<number[]>((done, fail) => { const id = ++last; waiting.set(id, { done, fail }); child.send({ id, samples }) })
    },
  }
}

export function voiceModel(room: string, fetched: () => Promise<string> = () => fetchModel(room)): VoiceModel {
  let now: Promise<ReturnType<typeof started>> | undefined
  const forget = () => { now = undefined }
  const open = () => now ??= fetched().then(file => started(file, forget)).catch((e: unknown) => { forget(); throw e })
  return {
    ready: async () => (await open()).up,
    voiceOf: async pcm => (await open()).ask(Float32Array.from(pcm, v => v / 32_768)),
    close() { void now?.then(m => m.stop(), shownToCaller); forget() },
  }
}
