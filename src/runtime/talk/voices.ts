import { setTimeout as sleep } from 'node:timers/promises'
import type { VoicePick } from '../../core/talk.ts'
import type { Voice } from './voice.ts'

type Note = (text: string) => void
type Awake = { name: string; is: Promise<Voice>; ready?: Voice }
type WakeOne = (pick: VoicePick, note: Note) => Promise<Voice>
const unheard = () => undefined
const ANSWER_MS = 2_000
const QUIET_MS = 5_000
const nameOf = (pick: VoicePick) => pick.host ? `${pick.host}:${pick.folder}` : ''

class WentQuiet extends Error {}

async function* neverQuiet(voice: Voice, { text, signal, pick }: { text: string; signal: AbortSignal; pick: VoicePick }, quietMs: number, onSound: () => void) {
  const stop = new AbortController(), sound = voice.speak(text, AbortSignal.any([signal, stop.signal]), pick)[Symbol.asyncIterator]()
  try {
    for (let first = true; ; first = false) {
      const timer = new AbortController()
      const next = await Promise.race([sound.next(), sleep(quietMs, undefined, { signal: timer.signal }).then(() => { throw new WentQuiet('The voice went quiet.') }, unheard)]).finally(() => timer.abort())
      if (!next || next.done) return
      if (first) onSound()
      yield next.value
    }
  } finally { stop.abort() }
}

export function voices(wakeOne: WakeOne, { answerMs = ANSWER_MS, quietMs = QUIET_MS } = {}) {
  let mac: Awake | undefined, far: Awake | undefined, late = ''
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
    if (!ready) wake(pick).catch(unheard)
    if (pick.host && ready && !onMac.has(reply)) {
      try {
        return yield* neverQuiet(ready, { text, signal: reply, pick }, quietMs, () => spokenBy(`${pick.speaker} on ${pick.host}`))
      } catch (e) {
        if (reply.aborted) throw e
        console.error(`kage talk: ${pick.host} could not speak, so the Mac did:`, e)
        if (e instanceof WentQuiet && far === had) { shut(had); far = undefined }
      }
    }
    onMac.add(reply)
    spokenBy('mac')
    yield* (await wake(here(pick))).speak(text, reply, pick)
  }

  return { wake, forCall, speak, close() { shut(mac); shut(far); mac = undefined; far = undefined } }
}
