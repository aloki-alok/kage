import { agentTag, typedByPerson, type SlackMessage } from './slack-message.ts'
import { oneLine } from './text.ts'

export type MentionEvent = { kind: 'mention'; thread: string; who: string; text: string } | { kind: 'reply'; thread: string; channel?: string }
type Unreplied = { thread: string; who: string; text: string; when: string }

const QUIET_MS = 2 * 3600_000, KEEP_MS = 3 * 24 * 3600_000, TEXT_MAX = 160

export function mentionEvent(m: SlackMessage & { user_team?: string }, ids: { owner: string; bot: string; name: string; team?: string }): MentionEvent | undefined {
  if (!m.user || m.channel_type === 'im' || m.channel_type === 'mpim') return undefined
  const thread = `${m.channel}:${m.thread_ts ?? m.ts}`
  if (m.user === ids.owner) return { kind: 'reply', thread, ...!m.thread_ts && { channel: m.channel } }
  if (ids.team && m.user_team && m.user_team !== ids.team) return undefined
  const text = m.text ?? ''
  if (!typedByPerson(m) || m.user === ids.bot || !text.includes(`<@${ids.owner}>`) || agentTag(ids.bot, ids.name).test(text)) return undefined
  return { kind: 'mention', thread, who: m.user, text }
}

export const mentionRow = (e: MentionEvent) => e.kind === 'mention' ? ['mention', e.thread, e.who, oneLine(e.text).slice(0, TEXT_MAX)] : e.channel ? ['channel-reply', e.channel] : ['reply', e.thread]

const closeChannel = (open: Map<string, Unreplied>, channel: string) => [...open.keys()].filter(t => t.startsWith(`${channel}:`)).forEach(t => open.delete(t))

function openThreads(tsv: string): Map<string, Unreplied> {
  const open = new Map<string, Unreplied>()
  for (const line of tsv.split('\n')) {
    const [when = '', status, thread = '', who = '', text = ''] = line.split('\t')
    if (status === 'mention') open.set(thread, { thread, who, text, when })
    if (status === 'reply' || status === 'shown') open.delete(thread)
    if (status === 'channel-reply') closeChannel(open, thread)
  }
  return open
}

export const unrepliedMentions = (tsv: string, now: number): Unreplied[] =>
  [...openThreads(tsv).values()].filter(m => { const age = now - Date.parse(m.when); return age >= QUIET_MS && age <= KEEP_MS })

export function mentionToKeep(tsv: string, e: MentionEvent): string[] | undefined {
  if (e.kind === 'mention') return mentionRow(e)
  const open = [...openThreads(tsv).keys()]
  return open.some(t => t === e.thread || (!!e.channel && t.startsWith(`${e.channel}:`))) ? mentionRow(e) : undefined
}

export function mentionNote(items: Unreplied[], placeOf: (thread: string) => string): string | undefined {
  if (!items.length) return undefined
  const said = (t: string) => oneLine(t.replace(/<!(?:channel|here|everyone)[^>]*>/g, '')).trim()
  return [`*Mentioned, no reply from you (${items.length})*`, ...items.map(m => `• <@${m.who}> in ${placeOf(m.thread)}: ${said(m.text)}`)].join('\n')
}
