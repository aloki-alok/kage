import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { numbersAsWords } from '../../core/spoken-numbers.ts'
import { childModel, type ChildModel } from './child-model.ts'
import { speechFiles, type SpeechFiles } from './speech-files.ts'

export type NearVoice = { fetch: () => void; warm: (locale?: string) => Promise<void>; say: (text: string, locale: string | undefined) => Promise<Buffer | undefined>; close: () => void }
type Model = ChildModel<{ text: string; language: string }, Uint8Array>
type Options = { files?: SpeechFiles; model?: Model; retryMs?: number; home?: () => Promise<string | undefined> }

const LANGUAGES = new Set(['en', 'ko', 'ja', 'ar', 'bg', 'cs', 'da', 'de', 'el', 'es', 'et', 'fi', 'fr', 'hi', 'hr', 'hu', 'id', 'it', 'lt', 'lv', 'nl', 'pl', 'pt', 'ro', 'ru', 'sk', 'sl', 'sv', 'tr', 'uk', 'vi'])
const LOAD_MS = 5_000
const ASK_MS = 10_000
const RETRY_MS = 10 * 60_000

const NOTHING_TO_SAY = /^[^\p{L}\p{N}]*$/u
const OTHER_LETTERS = /[^\P{L}\p{Script=Latin}]/u
const tongueIn = (locale: string) => /[a-z]{2,3}/.exec(locale)?.[0]
const ofThisMac = () => promisify(execFile)('/usr/bin/defaults', ['read', '-g', 'AppleLanguages']).then(r => tongueIn(r.stdout), () => undefined)
const told = (what: string) => (e: unknown) => { console.error(`kage talk: the voice on this Mac ${what}, so the built-in one speaks:`, e) }

export function nearVoice(room: string, { files = speechFiles(room), model = childModel({ fetched: async () => files.folder, program: join(import.meta.dirname, 'near-speech.ts'), loadMs: LOAD_MS, askMs: ASK_MS, stopped: 'The voice on this Mac stopped.' }), retryMs = RETRY_MS, home = ofThisMac }: Options = {}): NearVoice {
  let fetching = false, loading: Promise<boolean> | undefined, own: Promise<string | undefined> | undefined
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
    return loading ??= model.ready().then(() => true, e => { told('did not start')(e); return false })
  }

  return {
    fetch: () => { if (!files.here()) fetchOnce() },
    warm: async locale => { if (LANGUAGES.has(await tongueOf(locale) ?? '')) void ready() },
    async say(text, locale) {
      const language = await tongueOf(locale) ?? '', said = language === 'en' ? numbersAsWords(text) : text
      if (NOTHING_TO_SAY.test(text)) return Buffer.alloc(0)
      if (!LANGUAGES.has(language) || /\p{N}/u.test(said) || (language === 'en' && OTHER_LETTERS.test(said)) || !await ready()) return undefined
      const mine = loading
      try { return Buffer.from(await model.ask({ text: said, language })) } catch (e) {
        if (loading !== mine) return undefined
        told('could not say a sentence')(e)
        if (!model.awake()) loading = Promise.resolve(false)
      }
    },
    close() { loading = undefined; model.close() },
  }
}
