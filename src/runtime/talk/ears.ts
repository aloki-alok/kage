import type { openEar } from './ear.ts'

type Ear = Awaited<ReturnType<typeof openEar>>
type Note = (text: string) => void
type Start = (language: string | undefined, quit: AbortSignal, note: Note) => Promise<Ear>

export const untilStopped = <T>(work: Promise<T>, signal: AbortSignal) => Promise.race([work, new Promise<never>((_, no) => signal.addEventListener('abort', () => no(new Error('The call ended first.')), { once: true }))])

export function earKeeper(start: Start) {
  let kept: { language: string | undefined; is: Promise<Ear>; ready?: Ear } | undefined
  let quit = new AbortController()

  function wake(language: string | undefined, note: Note): Promise<Ear> {
    if (kept && kept.language === language && kept.ready?.alive() !== false) return kept.is
    close()
    const made: NonNullable<typeof kept> = { language, is: start(language, quit.signal, note) }
    kept = made
    made.is.then(e => { made.ready = e }, () => { if (kept === made) kept = undefined })
    return made.is
  }

  function close() {
    kept?.ready?.close()
    kept = undefined
    quit.abort()
    quit = new AbortController()
  }

  return { open: (language: string | undefined, note: Note, stop: AbortSignal) => untilStopped(wake(language, note), stop), close }
}
