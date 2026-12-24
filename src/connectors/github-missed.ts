import type { Inbox, Saved } from '../runtime/store.ts'
import { log } from '../runtime/log.ts'
import type { appDeliveries, Delivered } from './github-app.ts'

type Options = {
  saved: Saved; inbox: Inbox; now?: () => number
  deliveries: ReturnType<typeof appDeliveries>
  run: (type: string, body: string, source: string) => Promise<unknown>
}
const HEARD_UNTIL = 'github-heard-until'
const LOOK_MS = 60_000
const LISTED_LATE_MS = 5 * 60_000
const FURTHEST_MS = 86_400_000
const TRIES = 5
const STALE_WHEN_LATE = new Set(['installation'])

export function missedEvents(o: Options) {
  const now = o.now ?? Date.now
  let looking = false
  const tries = new Map<string, number>()
  const heard = (guid: string) => o.inbox.has(`github:${guid}`)

  async function payloadOf(d: Delivered): Promise<string | undefined> {
    try { return JSON.stringify(await o.deliveries.payload(d.id)) } catch (e) {
      const n = (tries.get(d.guid) ?? 0) + 1
      tries.set(d.guid, n)
      log(`github could not read missed event ${d.guid}, try ${n} of ${TRIES}`, e)
      return undefined
    }
  }

  async function readMissed(from: number) {
    const failed = (await o.deliveries.since(from)).filter(d => d.status_code < 200 || d.status_code >= 300)
    let ran = 0, waiting = false
    for (const d of failed.sort((a, b) => Date.parse(a.delivered_at) - Date.parse(b.delivered_at))) {
      if (STALE_WHEN_LATE.has(d.event) || heard(d.guid) || (tries.get(d.guid) ?? 0) >= TRIES) continue
      const source = `github:${d.guid}`, body = await payloadOf(d)
      if (body === undefined) { waiting ||= tries.get(d.guid)! < TRIES; continue }
      if (!o.inbox.take(source, 'github', JSON.stringify({ type: d.event, body }))) continue
      ran++
      await o.run(d.event, body, source).catch(e => log('github missed event failed', source, e))
    }
    if (ran) log(`github: read ${ran} event${ran === 1 ? '' : 's'} that GitHub could not deliver`)
    return !waiting
  }

  async function look() {
    if (looking) return
    looking = true
    const started = now(), last = o.saved.load(HEARD_UNTIL)
    try {
      const done = typeof last !== 'number' || await readMissed(Math.max(last, started - FURTHEST_MS) - LISTED_LATE_MS)
      if (done) { o.saved.save(HEARD_UNTIL, started); tries.clear() }
    } catch (e) { log('github could not read the events it missed', e) } finally { looking = false }
  }

  return {
    look,
    start() {
      void look()
      const timer = setInterval(() => void look(), LOOK_MS)
      timer.unref()
      return () => clearInterval(timer)
    },
  }
}
