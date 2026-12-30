import { setTimeout as sleep } from 'node:timers/promises'
import { longestSpeech, type VoicePick } from '../../core/talk.ts'
import { VOICE_NAMES } from '../../core/talk-options.ts'
import type { TalkNote } from './log.ts'
import type { Voice } from './voice.ts'

type Note = (text: string) => void
type Awake = { name: string; is: Promise<Voice>; ready?: Voice }
type WakeOne = (pick: VoicePick, note: Note) => Promise<Voice>
const unheard = () => undefined
const ANSWER_MS = 2_000
const QUIET_MS = 5_000
const BYTES_A_SECOND = 24_000 * 2
const TRIES_A_CALL = 2
const nameOf = (pick: VoicePick) => pick.host ? `${pick.host}:${pick.folder}` : ''

class WentQuiet extends Error {}

export async function* neverQuiet(voice: Voice, { text, signal, pick }: { text: string; signal: AbortSignal; pick: VoicePick }, quietMs = QUIET_MS, onSound: () => void = unheard) {
  const stop = new AbortController(), sound = voice.speak(text, AbortSignal.any([signal, stop.signal]), pick)[Symbol.asyncIterator]()
  let left = longestSpeech(text) * BYTES_A_SECOND
  try {
    for (let first = true; left > 0; first = false) {
      const timer = new AbortController()
      const next = await Promise.race([sound.next(), sleep(quietMs, undefined, { signal: timer.signal }).then(() => { throw new WentQuiet('The voice went quiet.') }, unheard)]).finally(() => timer.abort())
      if (!next || next.done) return
      if (first) onSound()
      left -= next.value.length
      yield next.value
    }
    console.error(`kage talk: ${pick.host ? pick.speaker : 'the Mac voice'} dragged, so it was stopped: ${text.length} letters`)
  } finally { stop.abort() }
}

export function voices(wakeOne: WakeOne, { answerMs = ANSWER_MS, quietMs = QUIET_MS } = {}) {
  let mac: Awake | undefined, far: Awake | undefined, late = '', quiet = 0
  const onMac = new WeakSet<AbortSignal>()
  const shut = (voice?: Awake) => { if (voice?.ready) voice.ready.close(); else voice?.is.then(v => v.close(), unheard) }
  const at = (pick: VoicePick) => pick.host ? far : mac

  function wake(pick: VoicePick, note: Note = unheard): Promise<Voice> {
    const had = at(pick), name = nameOf(pick)
    if (had?.name === name && had.ready?.alive() !== false) return had.is
    shut(had)
    const made: Awake = { name, is: wakeOne(pick, note) }
    if (pick.host) far = made; else mac = made
    made.is.then(v => { made.ready = v; if (pick.host) late = v.alive() ? '' : name }, () => { if (far === made) far = undefined; if (mac === made) mac = undefined })
    return made.is
  }

  const here = ({ locale }: VoicePick): VoicePick => ({ ...locale && { locale } })

  async function forCall(pick: VoicePick, note: Note): Promise<void> {
    quiet = 0
    const waking = wake(pick, note), name = nameOf(pick)
    if (!pick.host) { await waking; return }
    const inTime = late !== name && await Promise.race([waking.then(() => true), sleep(answerMs, false, { ref: false })])
    if (!inTime) {
      late = name
      note(`${pick.host} is not ready yet, so the Mac voice starts`)
      await wake(here(pick))
    }
  }

  async function* speak(text: string, reply: AbortSignal, pick: VoicePick, spokenBy: (voice: string) => void = unheard) {
    const had = at(pick), ready = had?.name === nameOf(pick) && had.ready?.alive() ? had.ready : undefined
    if (!ready && quiet < TRIES_A_CALL) wake(pick).catch(unheard)
    if (pick.host && ready && !onMac.has(reply)) {
      try {
        return yield* neverQuiet(ready, { text, signal: reply, pick }, quietMs, () => spokenBy(`${pick.speaker} on ${pick.host}`))
      } catch (e) {
        if (reply.aborted) throw e
        console.error(`kage talk: ${pick.host} could not speak, so the Mac did:`, e)
        if (e instanceof WentQuiet && far === had) {
          quiet++
          late = nameOf(pick)
          shut(had)
          far = undefined
        }
      }
    }
    onMac.add(reply)
    spokenBy('mac')
    yield* (await wake(here(pick))).speak(text, reply, pick)
  }

  return { wake, forCall, speak, close() { shut(mac); shut(far); mac = undefined; far = undefined } }
}

function whyChanged(was: string, voice: string, pick: VoicePick) {
  if (!pick.host) return
  if (voice === 'mac') return `${pick.host} ${was ? 'stopped' : 'is late'}, so the Mac speaks`
  if (was === 'mac') return `${pick.host} is ready, so ${VOICE_NAMES[pick.speaker]} speaks`
}

export function voiceTold(log: TalkNote) {
  let last = '', host: string | undefined
  return (voice: string, pick: VoicePick, changed: Note | undefined) => {
    const was = host === pick.host ? last : '', same = voice === last
    last = voice
    host = pick.host
    if (!same) log('voice', { voice })
    const why = voice === was ? undefined : whyChanged(was, voice, pick)
    if (why) changed?.(why)
  }
}
