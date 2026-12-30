import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { phoneAlerts, type Look, type PhoneAlert, type Watched } from '../core/phone-alerts.ts'
import { replaceOwnerFile } from './phone-store.ts'
import { newPushKeys, pushRequest, type PushAddress } from './web-push.ts'

const SERVICES = ['fcm.googleapis.com', '.google.com', '.push.services.mozilla.com', '.notify.windows.com', '.push.apple.com']
const GIVE_UP_MS = 10 * 60_000
const GONE = new Set([404, 410])
const POST_MS = 15_000

function wakesPhones(endpoint: string): boolean {
  const url = URL.parse(endpoint)
  if (!url || url.protocol !== 'https:' || url.port || url.username || url.password) return false
  return SERVICES.some(s => s.startsWith('.') ? url.hostname.endsWith(s) : url.hostname === s)
}

const sized = (bytes: number) => z.string().refine(text => /^[\w-]+=*$/.test(text) && Buffer.from(text, 'base64url').length === bytes)
const address = z.strictObject({ endpoint: z.string().max(2000).refine(wakesPhones), p256dh: sized(65), auth: sized(16) })
const joining = z.looseObject({ endpoint: address.shape.endpoint, keys: z.looseObject({ p256dh: address.shape.p256dh, auth: address.shape.auth }) })
const stored = z.strictObject({ version: z.literal(1), keys: z.strictObject({ publicKey: z.string(), privateKey: z.string() }), phones: z.record(z.string(), address) })
type Stored = z.infer<typeof stored>

const thread = z.looseObject({ key: z.string(), state: z.string(), connector: z.string().optional(), replyAt: z.number().optional(), failed: z.boolean().optional(), muted: z.boolean().optional() })
const answers = {
  threads: z.looseObject({ rows: z.array(thread) }),
  waiting: z.looseObject({ rows: z.array(z.looseObject({ when: z.string(), thread: z.string() })) }),
  cards: z.looseObject({ rows: z.array(z.looseObject({ id: z.string(), key: z.string() })) }),
  settings: z.looseObject({ notifications: z.boolean() }),
}
type Question = keyof typeof answers
export type PushPost = (endpoint: string, request: ReturnType<typeof pushRequest>) => Promise<number>
type Unsent = { phone: string; alert: PhoneAlert; since: number }

function shelf(dir: string) {
  const file = join(dir, 'phone-alerts.json')
  let kept: Stored | undefined
  function read(): Stored | undefined {
    try {
      return stored.parse(JSON.parse(readFileSync(file, 'utf8')))
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') console.error('kage phone alerts: could not read the list, so phones must ask again:', (e as Error).name)
      return undefined
    }
  }
  const now = () => kept ??= read()
  function save(next: Stored) {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    replaceOwnerFile(file, JSON.stringify(next))
    kept = next
  }
  function ready(): Stored {
    const found = now()
    if (found) return found
    save({ version: 1, keys: newPushKeys(), phones: {} })
    return kept!
  }
  return {
    ready, now,
    put(phone: string, to: PushAddress) { const all = ready(); save({ ...all, phones: { ...all.phones, [phone]: to } }) },
    drop(phone: string) { const all = ready(), { [phone]: _, ...phones } = all.phones; save({ ...all, phones }) },
  }
}

const overHttps: PushPost = async (endpoint, { headers, body }) => {
  const reply = await fetch(endpoint, { method: 'POST', headers, body: new Uint8Array(body), redirect: 'error', signal: AbortSignal.timeout(POST_MS) })
  await reply.body?.cancel()
  return reply.status
}

export function phonePush(o: { dir: string; now: () => number; listed: (phone: string) => boolean; ask: (question: Question) => Promise<unknown>; post?: PushPost | undefined }) {
  const kept = shelf(o.dir), post = o.post ?? overHttps
  let watched: Watched | undefined, unsent: Unsent[] = [], looking = false

  async function answer<Q extends Question>(question: Q) {
    return answers[question].parse(await o.ask(question)) as z.infer<(typeof answers)[Q]>
  }

  async function lookNow(): Promise<Look> {
    const [threads, waiting, cards] = await Promise.all([answer('threads'), answer('waiting'), answer('cards')])
    return { threads: threads.rows, waiting: waiting.rows, cards: cards.rows }
  }

  async function deliver({ phone, alert }: Unsent): Promise<boolean> {
    const { keys, phones } = kept.ready(), to = phones[phone]
    if (!to || !o.listed(phone)) return true
    const text = JSON.stringify({ title: alert.title, body: alert.body, open: alert.open, silent: !alert.loud })
    const status = await post(to.endpoint, pushRequest(keys, to, { text, topic: alert.open, loud: alert.loud }, o.now()))
    if (GONE.has(status)) kept.drop(phone)
    else if (status >= 300) console.error('kage phone alerts: the service answered', status)
    return status < 300 || GONE.has(status)
  }

  async function send(all: Unsent[]) {
    const done = await Promise.all(all.map(u => deliver(u).catch((e: Error) => { console.error('kage phone alerts: could not send:', e.name); return false })))
    unsent = all.filter((u, i) => !done[i] && o.now() - u.since < GIVE_UP_MS)
  }

  async function round() {
    const phones = Object.keys(kept.now()?.phones ?? {}).filter(o.listed)
    if (!phones.length) { watched = undefined; unsent = []; return }
    const { next, send: fresh } = phoneAlerts(watched, await lookNow(), o.now())
    watched = next
    const wanted = fresh.length && (await answer('settings')).notifications ? fresh : []
    const due = [...unsent.filter(u => o.now() - u.since < GIVE_UP_MS), ...wanted.flatMap(alert => phones.map(phone => ({ phone, alert, since: o.now() })))]
    if (due.length) await send(due)
  }

  return {
    key: () => kept.ready().keys.publicKey,
    join(phone: string, given: unknown): boolean {
      const read = joining.safeParse(given)
      if (read.success) kept.put(phone, { endpoint: read.data.endpoint, p256dh: read.data.keys.p256dh, auth: read.data.keys.auth })
      return read.success
    },
    leave(phone: string) { if (kept.now()?.phones[phone]) kept.drop(phone) },
    async look() {
      if (looking) return
      looking = true
      try { await round() } catch (e) { console.error('kage phone alerts: could not look:', (e as Error).name) } finally { looking = false }
    },
  }
}
