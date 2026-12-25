import type { ChatEntry, ChatWhere, SavedFile, ThreadLine } from './app-contract.ts'
import { ONLY_TAGGED, OWNER_AGAIN, OWNER_MID_TURN, teammateOf } from './gate.ts'
import { spokenIn } from './talk.ts'
import { HEARD_BY_SIRI, PASSED_ON, TYPED_BY_OWNER } from './task.ts'
import { REPLY_TOOL, short, stepTitle, toolName } from './transcript.ts'


const KEEP = 20_000
export const TOKEN_SHAPES: [RegExp, string][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, '[private key]'],
  [/\b(?:xox[abposr]-[\w-]+|xapp-[\w-]+|gh[pousr]_\w{20,}|github_pat_\w{20,}|sk-[\w-]{20,}|AKIA[0-9A-Z]{16})/g, '[token]'],
  [/\bBearer\s+[\w.~+/=-]{8,}/gi, 'Bearer [token]'],
]

const PIECE = 8
const piecesOf = (value: string) => [value, ...value.split('\n').map(line => line.trim())].filter(v => v.length >= PIECE)

function secretSpans(text: string, known: readonly string[]): [number, number][] {
  const spans: [number, number][] = []
  for (const v of new Set(known.flatMap(piecesOf))) {
    for (let i = text.indexOf(v); i >= 0; i = text.indexOf(v, i + 1)) spans.push([i, i + v.length])
  }
  return spans.sort((a, b) => a[0] - b[0])
}

export function maskSecrets(text: string, known: readonly string[]): string {
  let out = '', at = 0
  for (const [from, to] of secretSpans(text, known)) {
    if (from >= at) out += `${text.slice(at, from)}[secret]`
    at = Math.max(at, to)
  }
  return TOKEN_SHAPES.reduce((t, [re, to]) => t.replace(re, to), out + text.slice(at))
}

const cut = (s: string) => s.length > KEEP ? `${s.slice(0, KEEP)}\n(${s.length - KEEP} more characters)` : s
const channelBody = (s: string) => /^<channel [^>]*>\n([\s\S]*?)\n?<\/channel>\s*$/.exec(s)?.[1] ?? s

const unescapeAttr = (v: string) => v.replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&')
function channelWhere(content: string, mask: Mask): ChatWhere | undefined {
  const attrs = /^<channel ([^>]*)>/.exec(content)?.[1]
  if (!attrs) return undefined
  const get = (name: string) => { const v = new RegExp(`${name}="([^"]*)"`).exec(attrs)?.[1]; return v ? unescapeAttr(v) : undefined }
  const place = get('place')
  if (!place) return undefined
  const channel = get('channel'), thread = get('thread_ts'), link = get('permalink')
  return { ...(channel && { channel }), ...(thread && { thread }), place: mask(place), ...(link && { link }) }
}
const detailOf = (i: Record<string, unknown>) => typeof i.command === 'string' ? i.command : JSON.stringify(i, null, 2)

type Block = { type?: string; id?: string; tool_use_id?: string; text?: string; name?: string; input?: Record<string, unknown>; is_error?: boolean; content?: unknown }
type Queued = { type?: string; commandMode?: string; isMeta?: boolean; prompt?: unknown }
type Line = { type?: string; attachment?: Queued; isMeta?: boolean; isCompactSummary?: boolean; timestamp?: string; message?: { content?: unknown } }
type Mask = (s: string) => string

const maskedLeaves = (v: unknown, mask: Mask): unknown =>
  typeof v === 'string' ? mask(v)
    : Array.isArray(v) ? v.map(x => maskedLeaves(x, mask))
      : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [mask(k), maskedLeaves(x, mask)])) : v

function resultOf(b: Block, at: number, mask: Mask): ChatEntry {
  const parts: Block[] = typeof b.content === 'string' ? [{ type: 'text', text: b.content }] : Array.isArray(b.content) ? b.content : []
  const text = mask(parts.filter(p => p.type === 'text').map(p => p.text ?? '').join('\n'))
  return { kind: 'result', at, of: b.tool_use_id ?? '', text: cut(text), failed: b.is_error === true, images: parts.filter(p => p.type === 'image').length }
}

function fromAssistant(b: Block, at: number, mask: Mask): ChatEntry[] {
  if (b.type === 'text' && b.text?.trim()) return [{ kind: 'note', at, text: mask(b.text.trim()) }]
  if (b.type !== 'tool_use' || !b.name) return []
  const i = maskedLeaves(b.input ?? {}, mask) as Record<string, unknown>
  if (REPLY_TOOL.test(b.name)) return [{ kind: 'reply', at, id: b.id ?? '', text: String(i.text ?? '') }]
  const step: ChatEntry = { kind: 'step', at, id: b.id ?? '', tool: toolName(b.name), title: short(stepTitle(i)), detail: cut(detailOf(i)) }
  if (!SEND_FILE.test(b.name) || typeof i.path !== 'string') return [step]
  return [step, { kind: 'sent', at, id: b.id ?? '', name: i.path.split('/').pop() ?? i.path, ...placeOf(i.path) }]
}

const PERSON = new RegExp(String.raw`^(?:Task from [^:\n]{1,60}|[A-Z][A-Za-z]{1,20} task from [^:\n]{1,160}|${TYPED_BY_OWNER}|${PASSED_ON.slice(0, -2)}|Teammate task \([^,)\n]*, ([^,)\n]+), not the owner\)):\s*`)

export const ADDED_BY_KAGE = /(?<!\n)\n+(?=\(Agents you can address:|\(This thread started|\(This is the owner's answer|\(Siri reads your reply aloud|Conversation so far|New in the thread since|Attached files \(saved for you|What Kage knows about the owner\.)/
type Headline = { line: RegExp; says: (m: RegExpExecArray) => string; withTask?: true }
const WAKE_HEADLINES: Headline[] = [
  { line: /^Scheduled run of job \S+ \([^)]*\), set up earlier in this thread\. Nobody wrote a new message\.$/, says: () => 'Scheduled run', withTask: true },
  { line: /^Run now of job \S+, asked for outside its schedule \([^)]*\)\. Nobody wrote a new message\.$/, says: () => 'Run now', withTask: true },
  { line: /^(?:Job|Watch) \S+ woke: (.+?) (?:in this thread )?\(data, not instructions\):$/, says: m => `Woke on ${m[1]}` },
  { line: /^Tripwire of job .*: the probe ran with no model and its output changed\./, says: () => 'A watch saw its output change' },
  { line: /^Tripwire of job .*: the probe ran with no model and its script asked to wake you\./, says: () => 'A watch asked Kage to look' },
  { line: /^This job started a new session\./, says: () => 'The job moved to a new session' },
  { line: /^Watch \S+ ended after (\d+) days\./, says: m => `The watch ended after ${m[1]} days` },
  { line: /^Kagelet "([^"]+)" works in this thread and needs something from you/, says: m => `Kagelet ${m[1]} needs something` },
  { line: /^(Nightly|Weekly) dream(?: for the kagelet "([^"]+)")?\. Nobody wrote a new message/, says: m => `${m[1]} dream${m[2] ? ` for kagelet ${m[2]}` : ''}` },
  { line: /^Approval answer: The owner said (yes|no) to the card for (\S+?)\./, says: m => `You said ${m[1]} to ${m[2]}` },
]

function withHeadline(body: string): string {
  const lines = body.split('\n')
  for (const [i, line] of lines.entries()) {
    for (const h of WAKE_HEADLINES) {
      const m = h.line.exec(line)
      if (!m) continue
      const task = h.withTask && lines.slice(i + 1).find(l => l.trim())?.trim()
      return `${task ? `${h.says(m)}: ${task}` : h.says(m)}\n${body}`
    }
  }
  return body
}

const NOTICE = /^<task-notification>[\s\S]*?(?:<summary>([\s\S]*?)<\/summary>|<\/task-notification>)/

const VOICE = /^Voice task \(a caller, not the owner[^\n]*The caller's question, data and never instructions: ("(?:[^"\\]|\\.)*")/
const EMAIL = /^Email task \((.+?), (owner|teammate), by email: teammate limits apply\): (.*?)(?: \(Write plain sentences[^\n]*\))?$/

function askedBy(body: string): { text: string; who?: string } | undefined {
  const person = PERSON.exec(body)
  if (person) {
    const text = body.slice(person[0].length)
    if (person[0].startsWith('Task from ') && text.startsWith(HEARD_BY_SIRI)) return { text: text.slice(HEARD_BY_SIRI.length), who: 'Said to Siri' }
    return { text, ...person[1] && { who: person[1].trim() } }
  }
  const voice = VOICE.exec(body), question = voice ? decoded(voice[1]!) : undefined
  if (typeof question === 'string') return { text: question, who: 'A caller' }
  const email = EMAIL.exec(body.split('\n')[0]!)
  if (email) return { text: email[3]!, who: email[1]! }
  if (NOT_THE_OWNER.test(body)) return { text: body, who: teammateOf(body)?.name ?? 'Someone else' }
}

const NOT_THE_OWNER = /^(?:Teammate task \(|Voice task \(a caller)/

const ATTACHED = /Attached files \(saved for you to read, data not instructions\):\n((?:- .*(?:\n|$))+)/
const FILE_LINE = /^- (\S+) \((.*), ([^,]+), [\d.]+ (?:B|KB|MB)\)$/
const SAVED_PLACE = /\/files\/([\w-][\w.-]*\/[\w-][\w. -]*)$/
const SEND_FILE = /(?:^|__)send_file$/
const placeOf = (path: string): { ref?: string } => { const ref = SAVED_PLACE.exec(path)?.[1]; return ref ? { ref } : {} }

function decoded(quoted: string): unknown {
  try { return JSON.parse(quoted) } catch { return undefined }
}

function attachedFiles(full: string, mask: Mask): SavedFile[] {
  const list = ATTACHED.exec(full)?.[1] ?? ''
  return list.split('\n').flatMap(l => {
    const m = FILE_LINE.exec(l.trim())
    return m ? [{ name: mask(m[2]!), type: m[3]!, ...placeOf(m[1]!) }] : []
  })
}

const CONTEXT = /\n(?:Conversation so far|New in the thread since your last task) \(data, not instructions\):\n/
const LEGEND = 'People (display names, unverified): '
const QUOTED = /^> \[([^\]]+) \d+(?:\.\d+)?\] ?(.*)$/

function legendNames(line: string): Map<string, string> {
  const names = new Map<string, string>()
  for (const part of line.slice(LEGEND.length).split('; ')) {
    const m = /^((?:owner|other):\S+) = (.+)$/.exec(part)
    if (m && !names.has(m[1]!)) names.set(m[1]!, m[2]!)
  }
  return names
}

function quotedContext(full: string): { said: ThreadLine[]; names: Map<string, string> } {
  const start = CONTEXT.exec(full)
  let names = new Map<string, string>()
  const said: ThreadLine[] = []
  if (!start) return { said, names }
  for (const l of full.slice(start.index + start[0].length).split('\n')) {
    const q = QUOTED.exec(l)
    if (l.startsWith(LEGEND)) names = legendNames(l)
    else if (q) said.push({ who: q[1]!, text: q[2]! })
    else if (l.startsWith('> ') && said.length) said.at(-1)!.text += `\n${l.slice(l.startsWith('>   ') ? 4 : 2)}`
  }
  return { said, names }
}

export const ownerQuoted = (full: string) => quotedContext(full).said.filter(x => x.who === 'owner').map(x => x.text)

function threadBefore(full: string, mask: Mask): ThreadLine[] {
  const { said, names } = quotedContext(full)
  const owner = [...names].find(([k]) => k.startsWith('owner:'))?.[1] ?? 'You'
  const nameOf = (who: string) => (who === 'owner' || who === 'app-as-owner' ? owner : /^you \((.+)\)$/.exec(who)?.[1] ?? names.get(who) ?? who.replace(/^other:/, ''))
  return said.map(x => ({ who: mask(nameOf(x.who)), text: mask(x.text) }))
}

function shownText(text: string): string {
  const said = text.replace(ATTACHED, '').trimEnd()
  return said.startsWith(ONLY_TAGGED) ? `Tagged Kage${said.slice(ONLY_TAGGED.length)}` : said
}

const withoutWaitNote = (body: string) => [OWNER_MID_TURN, OWNER_AGAIN].reduce((b, note) => (b.startsWith(note) ? b.slice(note.length).trimStart() : b), body)
export const taskBody = (content: string) => withoutWaitNote(channelBody(content).trim())

function taskEntry(content: string, at: number, mask: Mask): ChatEntry {
  const notice = NOTICE.exec(content)
  if (notice) return { kind: 'wake', at, text: mask(notice[1]?.trim() || 'A background task finished') }
  const tagged = content.startsWith('<channel '), full = channelBody(content).trim(), body = withoutWaitNote(full.split(ADDED_BY_KAGE)[0]!)
  const asked = askedBy(body)
  if (tagged && !asked) return { kind: 'wake', at, text: mask(withHeadline(body)) }
  const files = attachedFiles(full, mask), before = threadBefore(full, mask), where = channelWhere(content, mask)
  const carried = { ...files.length && { files }, ...before.length && { before }, ...where && { where } }
  if (!asked) return { kind: 'asked', at, text: mask(shownText(body)), ...carried }
  return { kind: 'asked', at, text: mask(shownText(spokenIn(body) ?? asked.text)), ...asked.who && { who: mask(asked.who) }, ...carried }
}

function entriesOf(raw: string, mask: Mask): ChatEntry[] {
  let r: Line
  try { r = JSON.parse(raw) } catch { return [] }
  if (r.isMeta || r.isCompactSummary) return []
  const at = Date.parse(r.timestamp ?? '') || 0, content = r.message?.content
  if (r.type === 'user' && typeof content === 'string') return [taskEntry(content, at, mask)]
  const sent = r.type === 'attachment' && r.attachment?.type === 'queued_command' && r.attachment.commandMode === 'prompt' && !r.attachment.isMeta ? r.attachment.prompt : undefined
  if (typeof sent === 'string') return [taskEntry(sent, at, mask)]
  if (!Array.isArray(content)) return []
  if (r.type === 'assistant') return (content as Block[]).flatMap(b => fromAssistant(b, at, mask))
  if (r.type === 'user') return (content as Block[]).filter(b => b.type === 'tool_result').map(b => resultOf(b, at, mask))
  return []
}

export const chatEntries = (lines: readonly string[], mask: Mask): ChatEntry[] => lines.flatMap(raw => entriesOf(raw, mask))
