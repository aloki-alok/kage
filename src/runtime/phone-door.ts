import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import type { Socket } from 'node:net'
import { appRoute, cookieValue } from '../core/app-contract.ts'
import { phoneMay } from '../core/phone-actions.ts'
import { knock, type phoneComputer } from '../core/phone-knock.ts'
import { readBody } from '../connectors/webhook.ts'
import { appAnswers, isShared, type Answering } from './app-answers.ts'
import { SAFE_HEADERS, listenOn, parsedJson, timedServer, type Clock } from './app-reply.ts'
import type { PhoneBook } from './phone-book.ts'

const PHONE_COOKIE = '__Host-kage_phone'
const COOKIE_SECONDS = 60 * 24 * 3600
const PAIR_BYTES = 1024

type Door = { peer: (socket: Socket) => Promise<boolean>; port: number; book: PhoneBook; answering: Answering; computer: () => Promise<ReturnType<typeof phoneComputer>> }

const cookie = (token: string) => `${PHONE_COOKIE}=${token}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${COOKIE_SECONDS}`
const pathOf = (req: IncomingMessage) => URL.parse(req.url ?? '/', 'http://phone.invalid')?.pathname ?? ''

function refuse(req: IncomingMessage, res: ServerResponse, reason: string) {
  console.error('kage phone door: refused', reason, req.method, JSON.stringify(pathOf(req).slice(0, 120)))
  if (res.headersSent || res.destroyed) return res.destroy()
  res.writeHead(403, { ...SAFE_HEADERS, 'content-type': 'application/json', 'cache-control': 'no-store' })
  res.end('{"error":"not allowed"}')
}

function secretIn(body: Buffer | undefined): string | undefined {
  const sent = parsedJson(body?.toString('utf8') ?? '')
  return typeof sent === 'object' && sent !== null && 'secret' in sent && typeof sent.secret === 'string' ? sent.secret : undefined
}

async function pair(o: Door, req: IncomingMessage, res: ServerResponse, login: string) {
  const path = pathOf(req)
  if (req.method !== 'POST' || (path !== '/api/pair/ask' && path !== '/api/pair/claim')) return refuse(req, res, 'not-paired')
  const body = await readBody(req, PAIR_BYTES)
  const { json } = o.answering
  if (path === '/api/pair/ask') {
    const reply = o.book.ask(login, req.headers['user-agent'])
    return json(res, 200, reply.kind === 'asked' ? { state: reply.kind, secret: reply.secret, number: reply.number, expiresAt: reply.expiresAt } : { state: reply.kind })
  }
  const secret = secretIn(body), reply = secret === undefined ? undefined : o.book.claim(secret)
  if (!reply) return refuse(req, res, 'bad-claim')
  if (reply.kind !== 'paired') return json(res, 200, reply.kind === 'waiting' ? { state: reply.kind, others: reply.others, expiresAt: reply.expiresAt } : { state: reply.kind })
  res.setHeader('set-cookie', cookie(reply.token))
  return json(res, 200, { state: reply.kind })
}

function peerCheck(peer: Door['peer']) {
  const known = new WeakMap<Socket, Promise<boolean>>()
  let stranger = false
  return {
    stranger: () => stranger,
    async trusted(socket: Socket) {
      const asked = known.get(socket) ?? peer(socket)
      known.set(socket, asked)
      const yes = await asked
      stranger = !yes
      return yes
    },
  }
}

function doorAnswers(o: Door, peers: ReturnType<typeof peerCheck>) {
  const who = new WeakMap<IncomingMessage, string>()
  const answer = appAnswers(o.answering, {
    signedIn: req => { const id = who.get(req); return id !== undefined && o.book.still(id) },
    ownOrigin: req => req.headers.origin === `https://${req.headers.host}`,
    fields: (route, body) => { const may = phoneMay(route, body); return may.ok ? may.fields : undefined },
    deny: (req, res, status) => refuse(req, res, `answer-${status}`),
  })

  return async function admit(req: IncomingMessage, res: ServerResponse, clock: Clock, loopback: number) {
    if (!await peers.trusted(req.socket)) return refuse(req, res, 'not-tailscale')
    const computer = await o.computer()
    if (res.destroyed || req.socket.destroyed) return
    const came = knock({ method: req.method, headers: req.headers }, computer)
    if (!came.ok) return refuse(req, res, came.reason)
    const token = cookieValue(req.headers.cookie, PHONE_COOKIE)
    const device = o.book.device(token)
    const route = appRoute(req.method ?? 'GET', req.url ?? '/', `127.0.0.1:${loopback}`, loopback)
    if (!device || token === undefined) {
      return req.method === 'GET' && route.kind === 'file' ? answer(req, res, clock, route) : pair(o, req, res, came.login)
    }
    if (!isShared(route) || (route.kind !== 'act' && !phoneMay(route).ok)) return refuse(req, res, 'computer-only')
    who.set(req, device.id)
    o.book.hold(device.id, res)
    if (route.kind === 'talk' && route.step === 'start') o.book.talking(device.id, route.params.get('talk') ?? '')
    if (route.kind !== 'file') res.setHeader('set-cookie', cookie(token))
    return answer(req, res, clock, route)
  }
}

export function phoneDoor(o: Door) {
  const peers = peerCheck(o.peer)
  const admit = doorAnswers(o, peers)
  let server: Server | undefined, open: Promise<number> | undefined, bound: number | undefined

  function listen(): Promise<number> {
    if (open) return open
    const made = timedServer(o.answering.limits, o.answering.json, (req, res, clock) => admit(req, res, clock, bound ?? o.port))
    server = made
    open = listenOn(made, o.port).then(port => bound = port, (e: unknown) => { open = undefined; throw e })
    return open
  }

  function close() {
    o.book.dropAll()
    o.book.forgetPairing()
    server?.closeAllConnections()
    server?.close()
    server = open = bound = undefined
  }

  return { listen, close, port: () => bound, stranger: peers.stranger }
}
