import type { Inbox, Saved } from '../runtime/store.ts'
import { log } from '../runtime/log.ts'
import type { appDeliveries } from './github-app.ts'

type Options = {
  saved: Saved; inbox: Inbox; now?: () => number
  deliveries: ReturnType<typeof appDeliveries>
  run: (type: string, body: string, source: string) => Promise<unknown>
}
const HEARD_UNTIL = 'github-heard-until'
const LOOK_MS = 60_000
const LISTED_LATE_MS = 5 * 60_000
const FURTHEST_MS = 86_400_000

export function missedEvents(o: Options) {
  const now = o.now ?? Date.now
  let looking = false
  const heard = (guid: string) => o.inbox.has(`github:${guid}`)

  async function readMissed(from: number) {
    const failed = (await o.deliveries.since(from)).filter(d => d.status_code < 200 || d.status_code >= 300)
    let ran = 0
    for (const d of failed.sort((a, b) => Date.parse(a.delivered_at) - Date.parse(b.delivered_at))) {
      if (heard(d.guid)) continue
      const source = `github:${d.guid}`, body = JSON.stringify(await o.deliveries.payload(d.id))
      if (!o.inbox.take(source, 'github', JSON.stringify({ type: d.event, body }))) continue
      ran++
      await o.run(d.event, body, source).catch(e => log('github missed event failed', source, e))
    }
    if (ran) log(`github: read ${ran} event${ran === 1 ? '' : 's'} that GitHub could not deliver`)
  }

  async function look() {
    if (looking) return
    looking = true
    const started = now(), last = o.saved.load(HEARD_UNTIL)
    try {
      if (typeof last === 'number') await readMissed(Math.max(last, started - FURTHEST_MS) - LISTED_LATE_MS)
      o.saved.save(HEARD_UNTIL, started)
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
