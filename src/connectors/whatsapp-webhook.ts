import { createHmac, timingSafeEqual } from 'node:crypto'
import type { RequestListener } from 'node:http'
import type { WahaPayload } from '../core/whatsapp.ts'
import { log } from '../runtime/log.ts'
import type { Inbox } from '../runtime/store.ts'
import { readBody } from './webhook.ts'

const MAX_BODY = 1_000_000

export function wahaIntake(body: string, inbox: Inbox): { source?: string; payload: WahaPayload } | undefined {
  const e = JSON.parse(body) as { event?: string; payload?: WahaPayload }
  if (e.event !== 'message.any' || !e.payload) return undefined
  const source = e.payload.id ? `wa:${e.payload.id}` : undefined
  if (source && !inbox.take(source, 'whatsapp', JSON.stringify(e.payload))) return undefined
  return { source, payload: e.payload }
}

const signed = (hmac: string, body: Buffer, given: string) => {
  const want = Buffer.from(createHmac('sha512', hmac).update(body).digest('hex'))
  const got = Buffer.from(given)
  return want.length === got.length && timingSafeEqual(want, got)
}

export function wahaHandler(hmac: string, inbox: Inbox, run: (p: WahaPayload, source?: string) => unknown, max = MAX_BODY): RequestListener {
  if (!hmac) throw new Error('the WAHA webhook needs an HMAC key')
  return (req, res) => {
    const given = req.headers['x-webhook-hmac']
    if (req.method !== 'POST' || req.url !== '/waha') { res.writeHead(404).end(); return }
    if (typeof given !== 'string' || !given) { res.writeHead(401).end(); return }
    void (async () => {
      const body = await readBody(req, max)
      if (!body) { res.writeHead(413).end(); req.destroy(); return }
      if (!signed(hmac, body, given)) { res.writeHead(401).end(); return }
      let got: ReturnType<typeof wahaIntake>
      try { got = wahaIntake(body.toString(), inbox) } catch (err) { log('whatsapp bad event', err); res.writeHead(400).end(); return }
      res.writeHead(200).end()
      if (got) void run(got.payload, got.source)
    })()
  }
}
