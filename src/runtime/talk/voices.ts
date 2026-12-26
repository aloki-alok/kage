import type { VoicePick } from '../../core/talk.ts'
import { voiceFor, type Voice } from './voice.ts'

type Note = (text: string) => void
type Awake = { name: string; is: Promise<Voice>; ready?: Voice }
const unheard = () => undefined
const nameOf = (pick: VoicePick) => pick.host ? `${pick.host}:${pick.folder}` : ''

export function voices(room: string, quit: () => AbortSignal, wakeOne: (pick: VoicePick, note: Note) => Promise<Voice> = (pick, note) => voiceFor(pick, { room, quit: quit(), note })) {
  let mac: Awake | undefined, far: Awake | undefined
  const shut = (voice?: Awake) => { if (voice?.ready) voice.ready.close(); else voice?.is.then(v => v.close(), unheard) }
  const at = (pick: VoicePick) => pick.host ? far : mac

  function wake(pick: VoicePick, note: Note = unheard): Promise<Voice> {
    const had = at(pick), name = nameOf(pick)
    if (had?.name === name && had.ready?.alive() !== false) return had.is
    shut(had)
    const made: Awake = { name, is: wakeOne(pick, note) }
    if (pick.host) far = made; else mac = made
    made.is.then(v => { made.ready = v }, () => { if (far === made) far = undefined; if (mac === made) mac = undefined })
    return made.is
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

  return { wake, forCall: wake, speak, close() { shut(mac); shut(far); mac = undefined; far = undefined } }
}
