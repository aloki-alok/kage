import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

export type Limits = { requestMs: number; uploadMs: number; stallMs: number }

export const LIMITS: Limits = { requestMs: 10_000, uploadMs: 10 * 60_000, stallMs: 30_000 }

export const SAFE_HEADERS = { 'x-frame-options': 'DENY', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' }

export type Json = (res: ServerResponse, status: number, value: object) => void

export const jsonHiding = (reveals: (body: string) => boolean): Json => function json(res, status, value) {
  const body = JSON.stringify(value)
  if (reveals(body)) return json(res, 502, { error: 'the hub answered with something the page may not see' })
  res.writeHead(status, { ...SAFE_HEADERS, 'content-type': 'application/json', 'cache-control': 'no-store' })
  res.end(body)
}

export const ACTION_BYTES = 64 * 1024

export function parsedJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e
    return undefined
  }
}

function bodyClock(req: IncomingMessage, res: ServerResponse) {
  let total: NodeJS.Timeout | undefined, stalled: NodeJS.Timeout | undefined
  const stop = () => { clearTimeout(total); clearTimeout(stalled) }
  function cut() {
    if (req.complete) return stop()
    const drop = () => req.socket.destroy()
    if (res.headersSent) return drop()
    res.writeHead(408, { ...SAFE_HEADERS, 'content-type': 'application/json', connection: 'close' })
    res.end(JSON.stringify({ error: 'that took too long to arrive' }), drop)
  }
  req.once('close', stop)
  return {
    within(ms: number) { clearTimeout(total); total = setTimeout(cut, ms) },
    dropWhenStalled(ms: number) { stalled = setTimeout(cut, ms); req.on('data', () => stalled?.refresh()) },
  }
}

export type Clock = ReturnType<typeof bodyClock>
type Answer = (req: IncomingMessage, res: ServerResponse, clock: Clock) => Promise<unknown>

export function timedServer({ requestMs, uploadMs }: Limits, json: Json, answer: Answer) {
  const timeouts = { headersTimeout: requestMs, requestTimeout: uploadMs + requestMs, connectionsCheckingInterval: Math.min(1_000, requestMs / 4) }
  return createServer(timeouts, (req, res) => {
    const clock = bodyClock(req, res)
    clock.within(requestMs)
    answer(req, res, clock).catch((e: Error) => {
      console.error('kage app bridge:', e.name, e.message)
      if (!res.headersSent) json(res, 500, { error: 'the app bridge failed on this request' })
    })
  })
}

export const listenOn = (server: Server, port: number) => new Promise<number>((resolve, reject) => {
  server.once('error', reject)
  server.listen(port, '127.0.0.1', () => resolve((server.address() as AddressInfo).port))
})
