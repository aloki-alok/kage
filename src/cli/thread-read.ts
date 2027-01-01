import type { ChatCursor, ChatEntry, MessageFound } from '../core/app-contract.ts'
import type { ChatPage } from '../runtime/chat-page.ts'
import { DB, needHub } from './home.ts'
import { askOrDie, cardsFor, ownerOnly } from './hub-ask.ts'
import { outputFlags, printJson } from './output.ts'
import { pickThread } from './pick-thread.ts'

const [verb, ...args] = process.argv.slice(2)
const out = outputFlags(args)
ownerOnly("a session cannot read the owner's chats.")

function usage(): never {
  console.error(`Usage: kage thread ${verb === 'read' ? 'read <place> [--last <n>]' : 'search <words>'} [--json] [--jq <filter>]`)
  process.exit(2)
}

async function rowsOf<T>(type: 'threads' | 'waiting') {
  const { rows } = await askOrDie<{ rows: T[]; refused?: string }>({ type }, `Could not list ${type}`, r => Array.isArray(r.rows))
  return rows
}

const threads = () => rowsOf<{ key: string; place: string; state: string }>('threads')

async function recent(key: string, left: number) {
  const entries: ChatEntry[] = [], seen = new Set<string>()
  let cursor: ChatCursor | undefined
  while (left > 0) {
    const page: ChatPage & { session: string } = await askOrDie<ChatPage & { session: string; refused?: string }>(
      { type: 'chat', key, ...cursor }, 'Could not read chat', r => Array.isArray(r.entries))
    for (let i = page.entries.length - 1; i >= 0 && left; i--) {
      const entry = page.entries[i]!
      entries.push(entry)
      if (entry.kind === 'asked' || entry.kind === 'reply') left--
    }
    seen.add(page.session)
    if (page.from > 0 && !(cursor && 'before' in cursor && page.from >= cursor.before)) cursor = { before: page.from, session: page.session }
    else if (page.prev && !seen.has(page.prev)) cursor = { tail: page.prev }
    else break
  }
  return entries.reverse()
}

async function readChat() {
  const at = out.args.indexOf('--last')
  const count = at < 0 ? '20' : out.args.splice(at, 2)[1] ?? ''
  const [arg] = out.args
  if (!arg?.trim() || arg.startsWith('--') || out.args.length !== 1 || !/^\d+$/.test(count) || !Number.isSafeInteger(Number(count)) || !Number(count)) usage()
  needHub(DB)
  const { key } = await pickThread(arg)
  const entries = await recent(key, Number(count))
  if (!out.json) {
    for (const entry of entries) {
      if (entry.kind === 'asked') console.log(`${entry.who || 'You'}: ${entry.text}`)
      if (entry.kind === 'reply') console.log(`Kage: ${entry.text}`)
    }
    return
  }
  const [list, waiting, cards] = await Promise.all([threads(), rowsOf<{ thread: string; what: string }>('waiting'), cardsFor(key)])
  const { place, state } = list.find(row => row.key === key) ?? { place: key, state: 'closed' }
  const question = waiting.find(row => row.thread === key)?.what
  await printJson({ key, place, state, entries, question, ...cards.length && { needsYes: cards.map(c => c.title) } }, out.jq)
}

async function searchChats() {
  const query = out.args.join(' ').trim()
  if (!query || out.args.some(word => word.startsWith('--'))) usage()
  needHub()
  const found = await askOrDie<MessageFound & { refused?: string }>({ type: 'search', query }, 'Could not search chats', r => Array.isArray(r.hits))
  const places = new Map(found.hits.length ? (await threads()).map(r => [r.key, r.place]) : [])
  const rows = found.hits.map(({ key, at, text }) => ({ key, place: places.get(key) ?? key, at, text }))
  if (found.partial) console.error('Some chats could not be searched.')
  if (found.more) console.error('More matches exist. Try more specific words.')
  if (out.json) await printJson(rows, out.jq)
  else if (!rows.length) console.log(`No chat mentions "${query}".`)
  else for (const row of rows) console.log(`${row.key}  ${row.place}  ${new Date(row.at).toISOString()}  ${row.text}`)
}

if (verb === 'read') await readChat()
else if (verb === 'search') await searchChats()
else usage()
