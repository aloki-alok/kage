import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { gunzipSync } from 'node:zlib'
import { pcmIn } from '../core/talk.ts'
import type { NoteLanguage } from '../core/whatsapp.ts'
import { log } from './log.ts'

export type NotePart = { name: string; url: string; sha256: string; size: number; archive?: true }
type NoteFiles = { here: () => boolean; fetch: () => Promise<void> }
type Engine = (args: string[], pcm: Buffer, stop: AbortSignal) => Promise<Record<string, unknown>>
type Decode = (ogg: Buffer, stop: AbortSignal) => Promise<Buffer>

const MODELS = 'https://huggingface.co/TelegramMessenger/TinyASR/resolve/0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239/models'
const model = (name: string, size: number, sha256: string): NotePart => ({ name, url: `${MODELS}/${name}.gz`, sha256, size })
const PROGRAM: NotePart = { name: 'hermes-asr', archive: true, size: 994_304, url: 'https://github.com/NousResearch/hermes-asr/releases/download/v0.1.0/hermes-asr-0.1.0-aarch64-apple-darwin.tar.gz', sha256: '92652833a0b5cbcf786c01470db4995a4d144ec1f2cc7acce0da306335a64275' }
const SPEECH_FINDER = model('silero_vad.onnx', 2_204_103, '4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13')
const LANGUAGE_FINDER = model('tinylid.bin', 4_443_098, '40237963d6012b31ac8a62a3efe887f0a1a1a07ed6dd99bf0b3e48b739029876')
const EUROPE = model('en-es-it-pt.tzf', 36_923_569, '7f2dcfcf16abd076769291aff538afa48ae08697c1ec69b90c7b9896f28b2e20')
const INDIA = model('hi-mr-ur.tzf', 42_916_681, 'e3e961db0dfb0fc7508b70015280a1e7aae97d5a458840ca08b7d475e59a94ed')
const MODEL_OF: Record<NoteLanguage, NotePart> = { en: EUROPE, es: EUROPE, it: EUROPE, pt: EUROPE, hi: INDIA, mr: INDIA, ur: INDIA }
const partsFor = (languages: readonly NoteLanguage[]) => [...new Set([PROGRAM, SPEECH_FINDER, ...languages.length > 1 ? [LANGUAGE_FINDER] : [], ...languages.map(l => MODEL_OF[l])])]

const DOWNLOAD_MS = 10 * 60_000
const RETRY_MS = 10 * 60_000
const NOTE_WORK = '.note-'
const PART_WORK = '.part-'
const run = promisify(execFile)

async function unpacked({ name, archive }: NotePart, bytes: Buffer, work: string): Promise<Buffer> {
  if (!archive) return gunzipSync(bytes)
  const file = join(work, 'archive')
  writeFileSync(file, bytes, { mode: 0o600 })
  await run('tar', ['-xzf', file, '-C', work])
  return readFileSync(join(work, name))
}

export function noteFiles(room: string, parts: NotePart[], get: typeof fetch = fetch): NoteFiles {
  const isHere = ({ name, size }: NotePart) => statSync(join(room, name), { throwIfNoEntry: false })?.size === size
  async function fetchPart(part: NotePart) {
    const res = await get(part.url, { signal: AbortSignal.timeout(DOWNLOAD_MS) })
    if (!res.ok) throw new Error(`the download of ${part.name} answered ${res.status}`)
    const bytes = Buffer.from(await res.arrayBuffer())
    if (createHash('sha256').update(bytes).digest('hex') !== part.sha256) throw new Error(`the ${part.name} that arrived was damaged`)
    const work = mkdtempSync(join(room, PART_WORK))
    try {
      const ready = join(work, 'ready')
      writeFileSync(ready, await unpacked(part, bytes, work), { mode: 0o600 })
      if (part.archive) chmodSync(ready, 0o700)
      renameSync(ready, join(room, part.name))
    } finally { rmSync(work, { recursive: true, force: true }) }
  }
  return {
    here: () => parts.every(isHere),
    async fetch() {
      mkdirSync(room, { recursive: true, mode: 0o700 })
      for (const part of parts.filter(p => !isHere(p))) await fetchPart(part)
    },
  }
}

const SYSTEM_FILES = ['/usr/lib', '/System/Library', '/System/Volumes/Preboot/Cryptexes'].map(p => `(subpath ${JSON.stringify(p)})`).join(' ')
export const walled = (room: string, program: string) => `(version 1)(deny default)(allow sysctl-read)(allow process-exec (literal ${JSON.stringify(program)}))(allow file-read* (literal "/") ${SYSTEM_FILES} (literal ${JSON.stringify(program)}) (subpath ${JSON.stringify(room)}))`

export const engineIn = (room: string, program = join(room, PROGRAM.name)): Engine => async (args, pcm, stop) => {
  const hearing = run('/usr/bin/sandbox-exec', ['-p', walled(room, program), program, ...args], { env: {}, signal: stop, killSignal: 'SIGKILL' })
  hearing.child.stdin?.on('error', () => {}).end(pcm)
  const said: unknown = JSON.parse((await hearing).stdout)
  return typeof said === 'object' && said !== null ? said as Record<string, unknown> : {}
}

const decodeIn = (room: string): Decode => async (ogg, stop) => {
  const work = mkdtempSync(join(room, NOTE_WORK)), from = join(work, 'note.ogg'), to = join(work, 'note.wav')
  try {
    writeFileSync(from, ogg, { mode: 0o600 })
    await run('/usr/bin/afconvert', ['-f', 'WAVE', '-d', 'LEI16@16000', '-c', '1', from, to], { env: {}, signal: stop, killSignal: 'SIGKILL' })
    return pcmIn(readFileSync(to))
  } finally { rmSync(work, { recursive: true, force: true }) }
}

type Parts = { files?: NoteFiles; engine?: Engine; decode?: Decode }

export function noteHearing(room: string, languages: readonly NoteLanguage[], { files = noteFiles(room, partsFor(languages)), engine = engineIn(room), decode = decodeIn(room) }: Parts = {}) {
  const at = (part: NotePart) => join(room, part.name), finder = ['--vad', at(SPEECH_FINDER)]
  let fetching = false

  function ready(): boolean {
    if (files.here()) return true
    if (fetching) return false
    fetching = true
    void files.fetch().then(() => { fetching = false; log('voice notes: the speech model is here') }, (e: unknown) => {
      log('voice notes: the speech model could not be downloaded', e)
      setTimeout(() => { fetching = false }, RETRY_MS).unref()
    })
    return false
  }

  async function languageOf(pcm: Buffer, stop: AbortSignal): Promise<NoteLanguage> {
    if (languages.length === 1) return languages[0]!
    const { language } = await engine(['detect', '--lid', at(LANGUAGE_FINDER), ...finder, '--candidates', languages.join(',')], pcm, stop)
    return languages.find(l => l === language) ?? languages[0]!
  }

  async function hear(ogg: Buffer, stop: AbortSignal): Promise<string> {
    const pcm = await decode(ogg, stop), language = await languageOf(pcm, stop)
    const { text } = await engine(['transcribe', '--model', at(MODEL_OF[language]), ...finder, '--language', language], pcm, stop)
    return typeof text === 'string' ? text.trim() : ''
  }

  return { ready, hear }
}

function cleanRoom(room: string): string {
  mkdirSync(room, { recursive: true, mode: 0o700 })
  for (const name of readdirSync(room)) if (name.startsWith(NOTE_WORK) || name.startsWith(PART_WORK)) rmSync(join(room, name), { recursive: true, force: true })
  return realpathSync(room)
}

export function notesHeardIn(languages: readonly NoteLanguage[] | undefined, room: string, get: typeof fetch = fetch) {
  if (!languages?.length) return undefined
  if (process.platform !== 'darwin' || process.arch !== 'arm64') { log('voice notes stay unheard: they need a Mac with Apple silicon'); return undefined }
  try {
    const inside = cleanRoom(room), hearing = noteHearing(inside, languages, { files: noteFiles(inside, partsFor(languages), get) })
    hearing.ready()
    return hearing
  } catch (e) {
    log('voice notes stay unheard: their folder cannot be used', e)
    return undefined
  }
}
