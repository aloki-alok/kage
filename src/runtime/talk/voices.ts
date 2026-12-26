import { setTimeout as sleep } from 'node:timers/promises'
import type { VoicePick } from '../../core/talk.ts'
import { voiceFor, type Voice } from './voice.ts'

type Note = (text: string) => void
type Awake = { name: string; is: Promise<Voice>; answered: Promise<void>; ready?: Voice }
type WakeOne = (pick: VoicePick, note: Note, answered: () => void) => Promise<Voice>
const unheard = () => undefined
const ANSWER_MS = 2_000
const nameOf = (pick: VoicePick) => pick.host ? `${pick.host}:${pick.folder}` : ''

export function voices(room: string, quit: () => AbortSignal, wakeOne: WakeOne = (pick, note, answered) => voiceFor(pick, { room, quit: quit(), note, answered }), answerMs = ANSWER_MS) {
  let mac: Awake | undefined, far: Awake | undefined, failed = ''
  const shut = (voice?: Awake) => { if (voice?.ready) voice.ready.close(); else voice?.is.then(v => v.close(), unheard) }
  const at = (pick: VoicePick) => pick.host ? far : mac

  function wake(pick: VoicePick, note: Note = unheard): Promise<Voice> {
    const had = at(pick), name = nameOf(pick)
    if (had?.name === name && had.ready?.alive() !== false) return had.is
    shut(had)
    const answer = Promise.withResolvers<void>()
    const made: Awake = { name, is: wakeOne(pick, note, answer.resolve), answered: answer.promise }
    if (pick.host) far = made; else mac = made
    made.is.then(v => { made.ready = v; if (pick.host) failed = v.alive() ? '' : name }, () => { if (far === made) far = undefined; if (mac === made) mac = undefined })
    return made.is
  }

  async function forCall(pick: VoicePick, note: Note): Promise<void> {
    const waking = wake(pick, note), name = nameOf(pick)
    if (!pick.host) { await waking; return }
    const inTime = failed !== name && await Promise.race([at(pick)!.answered.then(() => true), waking.then(() => true), sleep(answerMs, false, { ref: false })])
    if (inTime) await waking
    else note(`${pick.host} is not answering yet, so the Mac voice starts`)
  }

  async function* speak(text: string, signal: AbortSignal, pick: VoicePick, spokenBy: (voice: string) => void = unheard) {
    const had = at(pick), ready = had?.name === nameOf(pick) && had.ready?.alive() ? had.ready : undefined
    if (!ready) wake(pick).catch(unheard)
    let begun = false
    try {
      for await (const pcm of (ready ?? await wake({})).speak(text, signal, pick)) { if (!begun) spokenBy(ready && pick.host ? `${pick.speaker} on ${pick.host}` : 'mac'); begun = true; yield pcm }
    } catch (e) {
      if (!ready || !pick.host || begun || signal.aborted) throw e
      console.error(`kage talk: ${pick.host} could not speak, so the Mac did:`, e)
      spokenBy('mac')
      yield* (await wake({})).speak(text, signal, pick)
    }
  }

  return { wake, forCall, speak, close() { shut(mac); shut(far); mac = undefined; far = undefined } }
}
