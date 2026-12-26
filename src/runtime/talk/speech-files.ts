import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createWriteStream, mkdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'

const NAME = 'sherpa-onnx-supertonic-3-tts-int8-2026-05-11'
export type Pack = { url: string; sha256: string; name: string; sizes: Record<string, number> }
const SPEECH: Pack = {
  url: `https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/${NAME}.tar.bz2`,
  sha256: '82fa96f91c4ef8abaae3a14a3f4153facf88bed821d1f7331cec2700f432c427',
  name: NAME,
  sizes: { 'duration_predictor.int8.onnx': 3_700_147, 'text_encoder.int8.onnx': 36_416_150, 'vector_estimator.int8.onnx': 78_400_833, 'vocoder.int8.onnx': 25_991_073, 'tts.json': 8_253, 'unicode_indexer.bin': 262_144, 'voice.bin': 517_168 },
}
const DOWNLOAD_MS = 30 * 60_000

const sizeOf = (file: string) => statSync(file, { throwIfNoEntry: false })?.size
const whole = (folder: string, { sizes }: Pack) => Object.entries(sizes).every(([name, size]) => sizeOf(join(folder, name)) === size)

async function download(file: string, { url, sha256 }: Pack, get: typeof fetch) {
  const res = await get(url, { signal: AbortSignal.timeout(DOWNLOAD_MS) }), hash = createHash('sha256')
  if (!res.ok || !res.body) throw new Error(`The download of the voice answered ${res.status}.`)
  await pipeline(res.body, new Transform({ transform(bytes: Buffer, _, next) { hash.update(bytes); next(null, bytes) } }), createWriteStream(file, { mode: 0o600 }))
  if (hash.digest('hex') !== sha256) throw new Error('The voice that arrived was damaged.')
}

export type SpeechFiles = { folder: string; here: () => boolean; fetch: () => Promise<void> }

export function speechFiles(room: string, { get = fetch, pack = SPEECH }: { get?: typeof fetch; pack?: Pack } = {}): SpeechFiles {
  const folder = join(room, 'speech'), part = `${folder}.part`
  return {
    folder,
    here: () => whole(folder, pack),
    async fetch() {
      rmSync(part, { recursive: true, force: true })
      mkdirSync(part, { recursive: true, mode: 0o700 })
      try {
        const archive = join(part, 'archive')
        await download(archive, pack, get)
        await promisify(execFile)('tar', ['-xjf', archive, '-C', part])
        if (!whole(join(part, pack.name), pack)) throw new Error('The voice that arrived is not complete.')
        rmSync(folder, { recursive: true, force: true })
        renameSync(join(part, pack.name), folder)
      } finally { rmSync(part, { recursive: true, force: true }) }
    },
  }
}
