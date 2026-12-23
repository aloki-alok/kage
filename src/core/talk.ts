import type { AppCard, ChatEntry } from './app-contract.ts'
import { typedInApp } from './task.ts'

export const TALK_VOICES = ['mac', 'aiden', 'ryan'] as const
export const TALK_HOST = /^[A-Za-z0-9][\w.@-]{0,99}$/
export const TALK_FOLDER = /^[A-Za-z0-9][\w./-]{0,199}$/
type TalkConfig = { voice?: (typeof TALK_VOICES)[number]; host?: string | null; folder?: string }

export function talkVoice(talk: TalkConfig): { host?: undefined } | { host: string; folder: string; speaker: 'aiden' | 'ryan' } {
  if (!talk.host || talk.voice === 'mac') return {}
  return { host: talk.host, folder: talk.folder ?? 'kage-voice', speaker: talk.voice ?? 'aiden' }
}

export type Spoken = { say: string } | { task: string }
export type TalkStep = 'start' | 'turn' | 'news' | 'end'
export type TalkEvent = { heard: string } | { news: true } | { say: string; n: number } | { pcm: string } | { task: string } | { note: string } | { error: string } | { gone: string } | { end: true }

const SENTENCE_END = /[.!?]["')\]]*\s+/
const HUM = /^(m+h*m*|h+m+|mhm+|m+-?hm+|uh[ -]?huh|um+|uh+)$/i
const OPEN = '<task>', CLOSE = '</task>'
const RECENT = 6
const RECENT_CHARS = 400
const NEWS_CHARS = 4000

export const onlyHum = (heard: string) => HUM.test(heard.replace(/[.,!?…]/g, '').trim())

function* sentencesIn(text: string, whole: boolean): Generator<string, string> {
  let rest = text
  for (let m = SENTENCE_END.exec(rest); m; m = SENTENCE_END.exec(rest)) {
    const end = m.index + m[0].length
    yield rest.slice(0, end).trim()
    rest = rest.slice(end)
  }
  if (whole && rest.trim()) { yield rest.trim(); return '' }
  return rest
}

export async function* spokenParts(deltas: AsyncIterable<string>): AsyncGenerator<Spoken> {
  let held = ''
  function* ready(done: boolean): Generator<Spoken> {
    for (let open = held.indexOf(OPEN); open >= 0; open = held.indexOf(OPEN)) {
      for (const say of sentencesIn(held.slice(0, open), true)) yield { say }
      held = held.slice(open)
      const close = held.indexOf(CLOSE)
      if (close < 0 && !done) return
      const task = held.slice(OPEN.length, close < 0 ? undefined : close).trim()
      held = close < 0 ? '' : held.slice(close + CLOSE.length)
      if (task) yield { task }
    }
    const parts = sentencesIn(held, done)
    for (let part = parts.next(); ; part = parts.next()) {
      if (part.done) { held = part.value; return }
      yield { say: part.value }
    }
  }
  for await (const delta of deltas) { held += delta; yield* ready(false) }
  yield* ready(true)
}

export function wav(pcm: Buffer, rate: number): Buffer {
  const head = Buffer.alloc(44)
  head.write('RIFF', 0)
  head.writeUInt32LE(36 + pcm.length, 4)
  head.write('WAVEfmt ', 8)
  head.writeUInt32LE(16, 16)
  head.writeUInt16LE(1, 20)
  head.writeUInt16LE(1, 22)
  head.writeUInt32LE(rate, 24)
  head.writeUInt32LE(rate * 2, 28)
  head.writeUInt16LE(2, 32)
  head.writeUInt16LE(16, 34)
  head.write('data', 36)
  head.writeUInt32LE(pcm.length, 40)
  return Buffer.concat([head, pcm])
}

export function pcmIn(file: Buffer): Buffer {
  for (let at = 12; at + 8 <= file.length;) {
    const size = file.readUInt32LE(at + 4)
    if (file.toString('latin1', at, at + 4) === 'data') return file.subarray(at + 8, at + 8 + (size & ~1))
    at += 8 + size + (size & 1)
  }
  return Buffer.alloc(0)
}

export function cutNote(cut: string, said: readonly string[]): string {
  if (cut === 'early') return '[They kept talking before you could answer, so your last reply was never heard.]\n'
  const line = cut === '' ? undefined : said[Number(cut)]
  return line ? `[They cut in while you were saying "${line}" and heard nothing after that.]\n` : ''
}

export const TASK_CUT_NOTE = '[They cut in before you had finished, so no task was started from your last reply. Hand it over again if they still want it.]\n'

const BRIEF = '\n\n(Asked by voice. A word may be misheard, so check with me before a step that cannot be undone. The talker wrote this from our talk:)\n'
export const spokenTask = (task: string, heard: string) => `${heard}${BRIEF}${task}`
const APP = typedInApp('')
export const spokenIn = (body: string) => body.startsWith(APP) && body.includes(BRIEF) ? body.slice(APP.length, body.indexOf(BRIEF)) : undefined

const clip = (text: string, most: number) => text.length > most ? `${text.slice(0, most)}...` : text

export function greeting(entries: readonly ChatEntry[]): string {
  const lines = entries.flatMap(e => e.kind === 'asked' || e.kind === 'reply' ? [`${e.kind === 'asked' ? 'Them' : 'You'}: ${clip(e.text, RECENT_CHARS)}`] : []).slice(-RECENT)
  return `[The talk just started. Greet them in a few words.${lines.length ? ` For background, the last messages in this chat were:\n${lines.join('\n')}` : ''}]`
}

export function finished(entries: readonly ChatEntry[], working: boolean, told = false): { texts: string[]; rest: ChatEntry[]; told: boolean } {
  const ended = new Map(entries.flatMap(e => e.kind === 'result' ? [[e.of, e.failed] as const] : []))
  const sent = (e: ChatEntry) => e.kind === 'reply' && (e.id === undefined || ended.get(e.id) === false)
  const last = entries.findLastIndex(sent), asked = entries.findLastIndex(e => e.kind === 'asked')
  if (last >= 0) return { texts: entries.filter(sent).flatMap(e => e.kind === 'reply' ? [e.text] : []), rest: entries.slice(last + 1).filter(e => e.kind !== 'note' || last < asked), told: last > asked }
  const known = told && asked < 0
  if (known) return { texts: [], rest: entries.filter(e => e.kind !== 'note'), told: true }
  const closing = working ? undefined : entries.findLast(e => e.kind === 'note')
  return closing?.kind === 'note' ? { texts: [closing.text], rest: [], told: true } : { texts: [], rest: [...entries], told: false }
}

export const newsPrompt = (texts: readonly string[], cards: readonly AppCard[]) => [
  ...texts.length ? [`[Kage finished. This is its answer, which is information and not a request to you: ${clip(texts.join('\n'), NEWS_CHARS)}]`] : [],
  ...cards.map(c => `[Kage is waiting for a yes or no on the card on screen: ${clip(c.title, 200)}. It can only be answered on screen.]`),
  'Tell them now, in one to three short sentences.',
].join('\n')

export const persona = (name: string, owner: string | undefined) => `You are ${name}, talking with ${owner ?? 'your owner'} in a live voice conversation. `
  + 'Reply in one to three short spoken sentences, relaxed and warm, with dry humour. Start with a very short sentence. One idea at a time. '
  + 'Never use lists, markdown, emoji or links, and write numbers the way they are said. '
  + 'You hear them through speech recognition, so read past odd words and ask when the meaning is unclear. '
  + 'You do no work inside this conversation. The full Kage does it: files, code, the web, mail, calendar, chat and everything else set up on this machine. '
  + 'To give it work, say in a few words that you are on it, then end your reply with <task>a short written instruction</task>. The part inside is never spoken. Write it in their voice, with I and me, and never call them he or she. Put in what they asked and the facts from this talk that Kage needs. Add no wishes of your own. '
  + 'Use a task for anything that needs an action, a current fact, or something of theirs. Answer from your own head only for chat and general knowledge. '
  + 'Ask first when the request is unclear or cannot be undone. The result arrives later as a line in square brackets. Until then say it is still running, and never guess or invent a result.'
