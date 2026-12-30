import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'
import { numbersAsWords } from '../../core/spoken-numbers.ts'
import { childModel, type ChildModel } from './child-model.ts'
import { speechFiles, type SpeechFiles } from './speech-files.ts'

export type NearVoice = { fetch: () => void; warm: (locale?: string) => Promise<void>; say: (text: string, locale: string | undefined, spareMs?: number, style?: number) => Promise<Buffer | undefined>; close: () => void }
type Model = ChildModel<{ text: string; language: string; style?: number }, Uint8Array>
type Options = { files?: SpeechFiles; model?: Model; retryMs?: number; patienceMs?: number; home?: () => Promise<string | undefined> }

const LANGUAGES = new Set(['en', 'ko', 'ja', 'ar', 'bg', 'cs', 'da', 'de', 'el', 'es', 'et', 'fi', 'fr', 'hi', 'hr', 'hu', 'id', 'it', 'lt', 'lv', 'nl', 'pl', 'pt', 'ro', 'ru', 'sk', 'sl', 'sv', 'tr', 'uk', 'vi'])
const LOAD_MS = 30_000
const ASK_MS = 30_000
const PATIENCE_MS = 2_000
const TRIES = 2
const RETRY_MS = 10 * 60_000

const NOTHING_TO_SAY = /^[^\p{L}\p{N}]*$/u
const OTHER_LETTERS = /[^\P{L}\p{Script=Latin}]/u
const tongueIn = (locale: string) => /[a-z]{2,3}/.exec(locale)?.[0]
const ofThisMac = () => promisify(execFile)('/usr/bin/defaults', ['read', '-g', 'AppleLanguages']).then(r => tongueIn(r.stdout), () => undefined)
const told = (what: string) => (e: unknown) => { console.error(`kage talk: the voice on this Mac ${what}, so the built-in one speaks:`, e) }

function patience(ms: number) {
  let late: Promise<unknown> | undefined
  return {
    behind: () => late !== undefined,
    forget: () => { late = undefined },
    async inTime<T>(voice: Promise<T>, spareMs: number): Promise<T | undefined> {
      const answered = new AbortController()
      const tooLate = sleep(ms + spareMs, true, { signal: answered.signal }).catch(() => false)
      const slow = await Promise.race([voice.then(() => false), tooLate])
      answered.abort()
      if (!slow) return voice
      console.error('kage talk: the voice on this Mac is slow, so the built-in one speaks until it is done')
      const mine = voice.then(() => { if (late === mine) late = undefined })
      late = mine
    },
  }
}

export function nearVoice(room: string, { files = speechFiles(room), model = childModel({ fetched: async () => files.folder, program: join(import.meta.dirname, 'near-speech.ts'), loadMs: LOAD_MS, askMs: ASK_MS, stopped: 'The voice on this Mac stopped.' }), retryMs = RETRY_MS, patienceMs = PATIENCE_MS, home = ofThisMac }: Options = {}): NearVoice {
  let fetching = false, failed = 0, loading: Promise<boolean> | undefined, own: Promise<string | undefined> | undefined
  const wait = patience(patienceMs)
  const tongueOf = (locale: string | undefined) => locale ? tongueIn(locale) : own ??= home()

  function fetchOnce() {
    if (fetching) return
    fetching = true
    void files.fetch().then(() => { fetching = false }, (e: unknown) => {
      told('could not be downloaded')(e)
      setTimeout(() => { fetching = false }, retryMs).unref()
    })
  }

  function ready(): Promise<boolean> | false {
    if (!files.here()) { fetchOnce(); return false }
    if (failed >= TRIES) return false
    if (loading) return loading
    const mine: Promise<boolean> = model.ready().then(() => true, e => { if (loading === mine) crashed('did not start', e); return false })
    return loading = mine
  }

  function crashed(what: string, e: unknown) {
    told(what)(e)
    failed++
    loading = undefined
  }

  async function made(text: string, language: string, style?: number): Promise<Buffer | undefined> {
    if (!await ready()) return undefined
    const mine = loading
    try {
      const voice = Buffer.from(await model.ask({ text, language, ...style !== undefined && { style } }))
      if (loading === mine) failed = 0
      return voice
    } catch (e) {
      if (loading !== mine) return undefined
      if (model.awake()) told('could not say a sentence')(e)
      else crashed('stopped', e)
    }
  }

  return {
    fetch: () => { if (!files.here()) fetchOnce() },
    warm: async locale => { if (LANGUAGES.has(await tongueOf(locale) ?? '')) void ready() },
    async say(text, locale, spareMs = 0, style) {
      const language = await tongueOf(locale) ?? '', said = language === 'en' ? numbersAsWords(text) : text
      if (NOTHING_TO_SAY.test(text)) return Buffer.alloc(0)
      if (!LANGUAGES.has(language) || /\p{N}/u.test(said) || (language === 'en' && OTHER_LETTERS.test(said)) || wait.behind()) return undefined
      return wait.inTime(made(said, language, style), spareMs)
    },
    close() { loading = undefined; failed = 0; wait.forget(); model.close() },
  }
}
