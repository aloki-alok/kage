import { WebClient, type FetchFunction, type WebClientOptions } from '@slack/web-api'
import { writeFileSync } from 'node:fs'
import { log, logger } from '../../runtime/log.ts'
import { startFailedNote } from '../../core/sessions.ts'
import { LOCAL_BOT, LOCAL_DM, LOCAL_OWNER, LOCAL_TEAM, SLACK_OFF } from '../../core/slack-setup.ts'
import type { Task } from '../../core/task.ts'
import type { SlackLink } from './connect.ts'

export type Keep = (text: string) => boolean
type Call = { method: string; form: URLSearchParams }

let posts = 0
const nextTs = () => `${Math.floor(Date.now() / 1000)}.${String(++posts % 1_000_000).padStart(6, '0')}`
const json = (body: object) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })

function callOf(input: unknown, body: unknown): Call {
  return { method: String(input).split('/').at(-1)!, form: new URLSearchParams(typeof body === 'string' ? body : '') }
}

function kept({ form }: Call, keep: Keep): Response {
  const text = form.get('text') || form.get('blocks') || ''
  return keep(text) ? json({ ok: true, ts: nextTs(), channel: form.get('channel') }) : json({ ok: false, error: 'Kage could not keep this message in the app' })
}

const keptFetch = (dm: string, keep: Keep): FetchFunction => async (input, init) => {
  const call = callOf(input, init?.body), channel = call.form.get('channel')
  const own = channel === dm || channel === LOCAL_DM || channel === 'mac'
  if (call.method === 'chat.postMessage' && own) return kept(call, keep)
  if (call.method === 'users.info' || (call.method.startsWith('reactions.') && own)) return json({ ok: true })
  return json({ ok: false, error: SLACK_OFF })
}

export const keepingLocal = (keep: () => Keep | undefined): FetchFunction => (input, init) => {
  const to = keep(), call = to && callOf(input, init?.body)
  if (to && call?.method === 'chat.postMessage' && call.form.get('channel') === LOCAL_DM) return Promise.resolve(kept(call, to))
  return globalThis.fetch(input, init as RequestInit)
}

export const followingHub = (off: () => boolean, dm: () => string, keep: Keep): FetchFunction => (input, init) =>
  off() ? keptFetch(dm(), keep)(input, init) : globalThis.fetch(input, init as RequestInit)

export function localClients(o: { dm: string; keep: Keep }) {
  const options: WebClientOptions = { logger, fetch: keptFetch(o.dm, o.keep), retryConfig: { retries: 0 } }
  return { bot: new WebClient('local', options), user: new WebClient('local', options) }
}

const off = () => Promise.reject(new Error(SLACK_OFF))

export function localSlack(o: { dir: string; name: string; dm: string; keep: Keep; trouble?: string }): SlackLink {
  const status = () => {
    const line = `${o.trouble ? 'refused' : 'local'} ${new Date().toISOString()} pid ${process.pid} as @${o.name}${o.trouble ? `: ${o.trouble}` : ''}\n`
    try { writeFileSync(`${o.dir}/status`, line, { mode: 0o600 }) } catch (e) { log('could not write the status file', e) }
  }
  return {
    ids: { owner: LOCAL_OWNER, bot: LOCAL_BOT, botDm: o.dm, name: o.name, teammates: [], trusted: [], apps: [], team: LOCAL_TEAM },
    ownerName: 'the owner', botUser: o.name,
    transport: { on: () => undefined, start: async () => undefined },
    start: async () => status(),
    notifyOwner: async (text: string) => o.keep(text),
    failed: async (task: Task) => o.keep(startFailedNote(task.meta.place, undefined)),
    seen: () => {},
    cut: () => {},
    stopped: () => {},
    delivered: () => {},
    placeOf: async (channel: string) => channel,
    nameOf: async (id?: string) => id ?? '',
    knownNames: () => [],
    nameMap: () => ({}),
    afk: undefined, follow: undefined,
    replay: off,
    allow: () => {},
    say: off,
  }
}
