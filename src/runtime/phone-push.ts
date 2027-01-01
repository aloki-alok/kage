import { mkdirSync, readFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { phonePlan } from '../core/notify-plan.ts'
import { phoneAlerts, stillAsks, type Look, type PhoneAlert, type Watched } from '../core/phone-alerts.ts'
import { parsedJson } from './app-reply.ts'
import { replaceOwnerFile } from './phone-store.ts'
import { encrypted, MAX_PUSH_TEXT_BYTES, newPushKeys, pushRequest, type PushAddress } from './web-push.ts'

const SERVICES = ['fcm.googleapis.com', '.google.com', '.push.services.mozilla.com', '.notify.windows.com', '.push.apple.com']
const GIVE_UP_MS = 10 * 60_000
const GONE = new Set([404, 410])
const BUSY = new Set([408, 429])
const FIRST_WAIT_MS = 10_000
const POST_MS = 15_000

function wakesPhones(endpoint: string): boolean {
  const url = URL.parse(endpoint)
  if (!url || url.protocol !== 'https:' || url.port || url.username || url.password) return false
  return SERVICES.some(s => s.startsWith('.') ? url.hostname.endsWith(s) : url.hostname === s)
}

const sized = (bytes: number) => z.string().refine(text => /^[\w-]+=*$/.test(text) && Buffer.from(text, 'base64url').length === bytes)
const address = z.strictObject({ previews: z.boolean().optional().transform(on => on === false ? false : undefined), endpoint: z.string().max(2000).refine(wakesPhones), p256dh: sized(65), auth: sized(16) })
const joining = z.looseObject({ previews: address.shape.previews, endpoint: address.shape.endpoint, keys: z.looseObject({ p256dh: address.shape.p256dh, auth: address.shape.auth }) })
const stored = z.strictObject({ version: z.literal(1), keys: z.strictObject({ publicKey: z.string(), privateKey: z.string() }), phones: z.record(z.string(), address.extend({ endpoint: z.string() })) })
type Stored = z.infer<typeof stored>

const detail = z.string().optional()
const thread = z.object({ title: detail, topic: detail, place: detail, preview: detail, key: z.string(), state: z.string(), connector: z.string().optional(), replyAt: z.number().optional(), failed: z.boolean().optional(), muted: z.boolean().optional() })
const answers = {
  threads: z.looseObject({ rows: z.array(thread) }),
  waiting: z.looseObject({ rows: z.array(z.object({ what: detail, alertQuestion: detail, when: z.string(), thread: z.string() })) }),
  cards: z.looseObject({ rows: z.array(z.object({ title: detail, tool: detail, preview: detail, id: z.string(), key: z.string() })) }),
  settings: z.looseObject({ notifications: z.boolean() }),
}
type Question = keyof typeof answers
export type PushPost = (endpoint: string, request: ReturnType<typeof pushRequest>) => Promise<number>
type Unsent = { phone: string; alert: PhoneAlert; since: number; next: number; wait: number }

function realKey(phone: Pick<PushAddress, 'p256dh' | 'auth'>): boolean {
  try { return encrypted('', phone).length > 0 } catch { return false }
}

function shelf(dir: string) {
  const file = join(dir, 'phone-alerts.json')
  let kept: Stored | undefined
  function read(): Stored | undefined {
    let text: string
    try { text = readFileSync(file, 'utf8') } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
      return undefined
    }
    const found = stored.safeParse(parsedJson(text))
    if (found.success) return found.data
    console.error('kage phone alerts: the list is damaged or from a newer Kage, so it is set aside and each phone joins again when it opens Kage')
    renameSync(file, `${file}.unread`)
    return undefined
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
    put(phone: string, to: z.infer<typeof address>) { const all = ready(); save({ ...all, phones: { ...all.phones, [phone]: to } }) },
    drop(phone: string) { const all = ready(), { [phone]: _, ...phones } = all.phones; save({ ...all, phones }) },
  }
}

const overHttps: PushPost = async (endpoint, { headers, body }) => {
  const reply = await fetch(endpoint, { method: 'POST', headers, body: new Uint8Array(body), redirect: 'error', signal: AbortSignal.timeout(POST_MS) })
  await reply.body?.cancel()
  return reply.status
}

type Push = { dir: string; now: () => number; listed: (phone: string) => boolean; ask: (question: Question) => Promise<unknown>; post?: PushPost | undefined }

function carrier(o: Push, kept: ReturnType<typeof shelf>) {
  const post = o.post ?? overHttps

  async function deliver({ phone, alert }: Unsent): Promise<boolean> {
    const { keys, phones } = kept.ready(), to = phones[phone]
    if (!to || !o.listed(phone)) return true
    if (!wakesPhones(to.endpoint)) { kept.drop(phone); return true }
    const { title, body, sound } = phonePlan(alert, to.previews)
    const payload = { title, body, silent: !sound }
    const linked = JSON.stringify({ ...payload, open: alert.open })
    const text = Buffer.byteLength(linked) <= MAX_PUSH_TEXT_BYTES ? linked : JSON.stringify(payload)
    const status = await post(to.endpoint, pushRequest(keys, to, { text, topic: alert.open, loud: sound }, o.now()))
    if (GONE.has(status)) kept.drop(phone)
    else if (status >= 300) console.error('kage phone alerts: the service answered', status)
    return status < 500 && !BUSY.has(status)
  }

  async function notTaken(due: Unsent[]): Promise<Unsent[]> {
    const done = await Promise.all(due.map(u => deliver(u).catch((e: Error) => { console.error('kage phone alerts: could not send:', e.name); return false })))
    return due.filter((_, i) => !done[i]).map(u => ({ ...u, next: o.now() + u.wait, wait: u.wait * 2 }))
  }
  return notTaken
}

export function phonePush(o: Push) {
  const kept = shelf(o.dir), notTaken = carrier(o, kept)
  let watched: Watched | undefined, unsent: Unsent[] = [], looking = false, trouble = ''

  async function answer<Q extends Question>(question: Q) {
    return answers[question].parse(await o.ask(question)) as z.infer<(typeof answers)[Q]>
  }

  async function lookNow(): Promise<Look> {
    const [threads, waiting, cards] = await Promise.all([answer('threads'), answer('waiting'), answer('cards')])
    return { threads: threads.rows, waiting: waiting.rows, cards: cards.rows }
  }

  async function round() {
    const phones = Object.keys(kept.now()?.phones ?? {}).filter(o.listed)
    if (!phones.length) { watched = undefined; unsent = []; return }
    const { next, send: fresh } = phoneAlerts(watched, await lookNow(), o.now()), now = next.at
    const wanted = [
      ...unsent.filter(u => now - u.since < GIVE_UP_MS && (u.alert.ask || !fresh.some(newer => newer.open === u.alert.open))),
      ...fresh.flatMap(alert => phones.map(phone => ({ phone, alert, since: now, next: now, wait: FIRST_WAIT_MS }))),
    ]
    const due = ({ alert, next: at }: Unsent) => at <= now && (!alert.ask || stillAsks(next, alert.ask))
    const on = wanted.length > 0 && (await answer('settings')).notifications
    watched = next
    unsent = on ? [...wanted.filter(u => !due(u)), ...await notTaken(wanted.filter(due))] : []
  }

  return {
    key: () => kept.ready().keys.publicKey,
    join(phone: string, given: unknown): boolean {
      const read = joining.safeParse(given)
      if (!read.success || !realKey(read.data.keys)) return false
      kept.put(phone, { previews: read.data.previews, endpoint: read.data.endpoint, p256dh: read.data.keys.p256dh, auth: read.data.keys.auth })
      return true
    },
    leave(phone: string) {
      try { if (kept.now()?.phones[phone]) kept.drop(phone) } catch (e) {
        console.error('kage phone alerts: could not delete the address of a removed phone, which gets nothing anyway:', (e as Error).name)
      }
    },
    async look() {
      if (looking) return
      looking = true
      const before = trouble
      try { await round(); trouble = '' } catch (e) {
        trouble = (e as Error).name
        if (trouble !== before) console.error('kage phone alerts: could not look:', trouble)
      } finally { looking = false }
    },
  }
}
