import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { averageVoice, readVoiceBook, speechThirds, whoseVoice, type VoiceBook, type VoicesView, type Whose } from '../../core/owner-voice.ts'
import type { VoiceStep } from '../../core/talk.ts'
import type { VoiceModel } from './voice-model.ts'

const RATE = 16_000
const LEAST = RATE * 0.3
const MOST_OTHERS = 10
const TRIES_A_CALL = 3

const samplesOf = (clip: Buffer) => { const own = Uint8Array.from(clip.subarray(0, clip.length - clip.length % 2)); return new Int16Array(own.buffer) }

function voiceFile(room: string) {
  const file = join(room, 'voices.json')
  return {
    read: (): VoiceBook => { try { return readVoiceBook(readFileSync(file, 'utf8')) } catch { return readVoiceBook('') } },
    save(book: VoiceBook): VoicesView {
      const part = `${file}.${process.pid}.part`
      mkdirSync(room, { recursive: true, mode: 0o700 })
      writeFileSync(part, JSON.stringify(book), { mode: 0o600 })
      chmodSync(part, 0o600)
      renameSync(part, file)
      return view(book)
    },
    drop: () => rmSync(file, { force: true }),
  }
}

const view = ({ on, owner, others }: VoiceBook): VoicesView => ({ on, taught: Boolean(owner), others: others.map(o => o.name) })

async function voiceIn(clip: Buffer, model: VoiceModel): Promise<number[]> {
  const parts = speechThirds(samplesOf(clip))
  if (!parts) throw new Error('I heard too little speech. Read all three sentences, closer to the microphone.')
  const voices: number[][] = []
  for (const part of parts) voices.push(await model.voiceOf(part))
  const voice = averageVoice(voices)
  if (!voice) throw new Error('That sounded like more than one voice. Try again with nobody else talking.')
  return voice
}

export function knownVoices(room: string, model: VoiceModel) {
  const { read, save, drop } = voiceFile(room)

  async function teach(clip: Buffer, name: string | null): Promise<VoicesView> {
    if (name && !read().owner) throw new Error('Teach Kage your own voice first.')
    const voice = await voiceIn(clip, model), book = read()
    if (!name) return save({ ...book, owner: voice })
    const others = book.others.filter(o => o.name !== name)
    if (others.length >= MOST_OTHERS) throw new Error(`Kage can know ${MOST_OTHERS} other people. Remove one first.`)
    return save({ ...book, others: [...others, { name, voice }] })
  }

  function forget(name: string | null): VoicesView {
    const book = read()
    if (name) return save({ ...book, others: book.others.filter(o => o.name !== name) })
    drop()
    return view(read())
  }

  function onlyMe(on: boolean): VoicesView {
    const book = read()
    if (on && !book.owner) throw new Error('Teach Kage your voice first.')
    return save({ ...book, on })
  }

  let tries = TRIES_A_CALL, starting = false
  const wake = async () => { if (read().on) await model.ready() }

  function tryAgain() {
    if (starting || tries < 1 || !read().on) return
    starting = true
    tries--
    model.ready().catch((e: unknown) => { console.error('kage talk: the voice check did not start:', e) }).finally(() => { starting = false })
  }

  async function judged(clip: Buffer, book: VoiceBook): Promise<Whose | undefined> {
    const pcm = samplesOf(clip)
    return book.on && book.owner && pcm.length >= LEAST ? whoseVoice(book, await model.voiceOf(pcm), pcm.length / RATE) : undefined
  }

  return {
    async whose(clip: Buffer) {
      if (model.awake()) return judged(clip, read())
      tryAgain()
    },
    wake() { tries = TRIES_A_CALL; return wake() },
    async step(step: VoiceStep, params: URLSearchParams, clip: Buffer): Promise<VoicesView | { whose: Whose | null }> {
      if (step === 'teach') return teach(clip, params.get('name'))
      if (step === 'forget') return forget(params.get('name'))
      if (step === 'only-me') return onlyMe(params.get('on') === '1')
      if (step === 'whose') return { whose: await judged(clip, { ...read(), on: true }) ?? null }
      return view(read())
    },
  }
}
