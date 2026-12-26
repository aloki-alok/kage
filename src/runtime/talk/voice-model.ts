import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { childModel, type Limits } from './child-model.ts'

export type VoiceModel = { voiceOf: (pcm: Int16Array) => Promise<number[]>; ready: () => Promise<void>; awake: () => boolean; close: () => void }

const MODEL = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx'
const SHA256 = '98daf9bcf1c8abf3db374fec4c27a5eda7c58705bb3f180d057b085a72a88bb5'
const DOWNLOAD_MS = 120_000
const LOAD_MS = 20_000
const ASK_MS = 3_000
const NOT_FETCHED = 'The voice check could not be downloaded. Check the internet, then try again.'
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

export function voiceModel(room: string, { fetched = () => fetchModel(room), program = join(import.meta.dirname, 'voice-print.ts'), loadMs = LOAD_MS, askMs = ASK_MS }: Partial<Limits> & { fetched?: () => Promise<string> } = {}): VoiceModel {
  const { ask, ...model } = childModel<{ samples: Float32Array }, number[]>({ fetched, program, loadMs, askMs, stopped: GONE })
  return { ...model, voiceOf: pcm => ask({ samples: Float32Array.from(pcm, v => v / 32_768) }) }
}
