import { MAIN_CHAT } from '../core/conversations.ts'
import type { Hand } from '../core/app-hands.ts'
import { readOrder, withOrder, type AppLook, type AppOrder } from '../core/app-orders.ts'
import type { InboxAct } from '../core/inbox.ts'
import type { Saved } from '../runtime/store.ts'

type Answer = { text: string } | { refused: string }
type Told = { ok: true; key?: string; held?: true } | { refused: string }
type Options = {
  ask: (question: { type: string } & Record<string, unknown>) => Promise<Record<string, unknown>>
  inbox: (c: InboxAct, quote?: string) => Promise<Answer>
  tell: (key: string, text: string, quote: string) => Told
  start: (text: string, quote: string) => Told
  saved: Saved
  present: () => boolean
  now?: () => number
}
type Row = Record<string, unknown>

const TABLE = 'app-orders'
const VERBS = { run_job: 'run', pause_job: 'pause', resume_job: 'resume', archive_kagelet: 'archive', restore_kagelet: 'restore' } as const
const CHAT_FIELDS = ['key', 'title', 'topic', 'place', 'state', 'pinned', 'muted', 'archived', 'preview'] as const
const picked = (row: Row, fields: readonly string[]) => Object.fromEntries(fields.flatMap(f => row[f] === undefined ? [] : [[f, row[f]]]))
const told = (r: Told, done: string): Answer => 'refused' in r ? r : { text: `${r.held ? 'It waits: that chat is open in the owner\'s terminal.' : done}${r.key ? ` Chat key: ${r.key}` : ''}` }

export function appHands(o: Options) {
  const orders = () => (o.saved.load(TABLE) ?? []) as AppOrder[]
  const now = () => (o.now ?? Date.now)()

  async function press(question: { type: string } & Record<string, unknown>): Promise<Answer> {
    const r = await o.ask(question)
    return typeof r.refused === 'string' ? { refused: r.refused } : { text: typeof r.text === 'string' ? r.text : 'Done.' }
  }

  async function chat(key: string) {
    const row = (((await o.ask({ type: 'threads' })).rows ?? []) as Row[]).find(r => r.key === key)
    return key === MAIN_CHAT ? { title: 'the main chat', archived: false } : row && { title: String(row.title ?? row.topic ?? row.place ?? key), archived: row.archived !== undefined }
  }

  async function windowDo(h: Hand): Promise<Answer> {
    const order = readOrder(h.window ?? {})
    if (typeof order === 'string') return { refused: order }
    if ('key' in order && order.key && !await chat(order.key)) return { refused: `no chat has the key ${order.key}` }
    if (order.do === 'open' && !o.present()) return { refused: 'The app is not open on any screen, so there is nothing to show it in.' }
    o.saved.save(TABLE, withOrder(orders(), order, now()))
    return { text: o.present() ? 'Done. The app shows it now.' : 'Saved. The app shows it the next time it opens.' }
  }

  return {
    orders, chat,
    async look(what: AppLook): Promise<string> {
      if (what === 'settings') return JSON.stringify(await o.ask({ type: 'settings' }))
      if (what === 'jobs') return JSON.stringify(await o.ask({ type: 'jobs' }))
      const rows = ((await o.ask({ type: { cards: 'waiting', chats: 'threads', connectors: 'connectors' }[what] })).rows ?? []) as Row[]
      if (what === 'chats') return JSON.stringify([{ key: MAIN_CHAT, title: 'the main chat' }, ...rows.filter(r => r.key !== MAIN_CHAT).map(r => picked(r, CHAT_FIELDS))])
      if (what === 'connectors') return JSON.stringify(rows)
      const permissions = ((await o.ask({ type: 'cards' })).rows ?? []) as Row[]
      return JSON.stringify({ questions: rows.map(({ thread, ...r }) => ({ key: thread, ...r })), permissions: permissions.map(p => ({ ...picked(p, ['tool', 'description', 'place', 'preview']), only: 'the owner answers this one on its card' })) })
    },
    async act(h: Hand): Promise<Answer> {
      const { key = '', when = '', what, text = '', quote = '' } = h, item = { thread: key, when, ...what !== undefined && { what } }
      switch (h.action) {
        case 'answer': return o.inbox({ ...item, action: 'answer', text }, quote)
        case 'send_draft': return o.inbox({ ...item, action: 'send' })
        case 'dismiss': return o.inbox({ ...item, action: 'skip' })
        case 'start_chat': return told(o.start(text, quote), 'Started.')
        case 'message_chat': return told(o.tell(key, text, quote), 'Sent.')
        case 'stop_chat': return press({ type: 'end', key, cut: true })
        case 'run_job': case 'pause_job': case 'resume_job': return press({ type: 'job', id: h.id, action: VERBS[h.action] })
        case 'archive_kagelet': case 'restore_kagelet': return press({ type: 'kagelet', name: h.name, action: VERBS[h.action] })
        case 'disconnect': return press({ type: 'disconnect', connector: h.connector })
        case 'window': return windowDo(h)
        default: return press({ type: 'thread', key, action: h.action, ...h.title && { title: h.title } })
      }
    },
  }
}
