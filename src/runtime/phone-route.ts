import { PHONE_HTTPS_PORT, phoneComputer } from '../core/phone-knock.ts'
import { phoneRoute, serveOff, serveOn } from '../core/phone-serve.ts'
import { parsedJson } from './app-reply.ts'
import { type binCache } from './phone-world.ts'
import type { Reached, World } from './phone-switch.ts'
import { tailscaleAsk, tailscaleRun } from './tailscale.ts'

const STATUS_MS = 5000
const SERVE_MS = 30_000
const STOP_MS = 4000
const PORT_HELD = `Something else on this computer uses port ${PHONE_HTTPS_PORT} in Tailscale, so Kage changed nothing.`
const FORWARDED = 'Tailscale has a TCP forward to the port Kage needs for phones, which would skip its identity check, so phones are off.'
const STILL_FORWARDED = 'Phones are off. Tailscale still has a TCP forward to the port Kage uses for phones, so Kage keeps holding it. Remove the forward in Tailscale.'
const UNREAD = `Kage could not read what Tailscale shares on port ${PHONE_HTTPS_PORT}, so it changed nothing.`
const NOT_REMOVED = 'Kage stopped listening to phones, but could not remove its address from Tailscale.'

const said = (e: unknown) => ['stdout', 'stderr'].map(k => String((e as Record<string, unknown>)[k] ?? '')).join('\n')
const linkIn = (text: string) => /https:\/\/login\.tailscale\.com\/\S+/.exec(text)?.[0]
const notRemoved: Reached = { route: 'unknown', trouble: { problem: NOT_REMOVED } }

export async function reported(bin: string, args: string[], withinMs: number, signal?: AbortSignal): Promise<unknown> {
  try {
    return parsedJson(await tailscaleAsk(bin, args, withinMs, signal) || '{}')
  } catch (e) {
    console.error('kage phone: tailscale', args.join(' '), 'failed:', (e as Error).message)
    return undefined
  }
}

type Run = { bin: string; signal: AbortSignal }

const routeNow = async ({ bin, signal }: Run, name: string, port: number) => phoneRoute(await reported(bin, ['serve', 'status', '--json'], STATUS_MS, signal), name, port)
const stillThere = (route: ReturnType<typeof phoneRoute>): Reached => {
  if (route.forwarded) return { route: 'up', trouble: { problem: STILL_FORWARDED } }
  return route.leads ? { route: 'up', trouble: { problem: NOT_REMOVED } } : { route: 'none' }
}

async function openRoute(run: Run, name: string, port: number, stillWanted: () => boolean): Promise<Reached> {
  const route = await routeNow(run, name, port)
  const refused = (problem: string): Reached => ({ route: route.leads ? 'up' : 'none', trouble: { problem } })
  if (route.holder === 'unread') return { route: 'unknown', trouble: { problem: UNREAD } }
  if (route.forwarded) return { route: 'up', unsafe: true, trouble: { problem: FORWARDED } }
  if (route.funnel) return { ...refused(`Funnel is on for port ${PHONE_HTTPS_PORT}, which would make phones public, so Kage changed nothing.`), unsafe: route.leads }
  if (route.holder === 'other') return refused(PORT_HELD)
  if (route.holder === 'kage') return { route: 'up' }
  if (!stillWanted()) return { route: 'unknown' }
  try {
    await tailscaleAsk(run.bin, serveOn(port), SERVE_MS, run.signal)
    return { route: 'up' }
  } catch (e) {
    console.error('kage phone: tailscale serve failed:', said(e).trim())
    const link = linkIn(said(e))
    return { route: 'unknown', trouble: { problem: 'Tailscale did not open the address for phones.', ...link !== undefined && { link } } }
  }
}

async function closeRoute(run: Run, name: string, port: number): Promise<Reached> {
  const route = await routeNow(run, name, port)
  if (route.holder === 'unread') return notRemoved
  if (route.holder !== 'kage' && route.holder !== 'kage-old-name') return stillThere(route)
  try {
    if (route.holder === 'kage-old-name') await tailscaleAsk(run.bin, serveOn(port), SERVE_MS, run.signal)
    await tailscaleAsk(run.bin, serveOff, SERVE_MS, run.signal)
    return stillThere({ ...route, leads: route.forwarded })
  } catch (e) {
    console.error('kage phone: tailscale serve off failed:', said(e).trim())
    return notRemoved
  }
}

function closeRouteNow(bin: string, stored: string, port: number): Reached {
  const until = Date.now() + STOP_MS
  const run = (args: string[]) => tailscaleRun(bin, args, Math.max(1, until - Date.now()))
  try {
    const computer = phoneComputer(parsedJson(run(['status', '--json'])))
    const name = 'reason' in computer ? stored : computer.name
    const route = phoneRoute(parsedJson(run(['serve', 'status', '--json']) || '{}'), name, port)
    if (route.holder === 'unread') return notRemoved
    if (route.holder !== 'kage' && route.holder !== 'kage-old-name') return stillThere(route)
    if (route.holder === 'kage-old-name') run(serveOn(port))
    run(serveOff)
    return stillThere({ ...route, leads: route.forwarded })
  } catch (e) {
    console.error('kage phone: could not remove the address while stopping:', (e as Error).message)
    return notRemoved
  }
}

export function tailscaleRoute(bin: ReturnType<typeof binCache>): World['route'] {
  const ending = new AbortController()
  const running = async (work: (run: Run) => Promise<Reached>) => {
    const found = await bin.look()
    return found ? work({ bin: found, signal: ending.signal }) : notRemoved
  }
  return {
    present: async () => !!await bin.look(),
    open: (name, port, stillWanted) => running(run => openRoute(run, name, port, stillWanted)),
    close: (name, port) => running(run => closeRoute(run, name, port)),
    closeNow(name, port) {
      const found = bin.found()
      return found ? closeRouteNow(found, name, port) : notRemoved
    },
    abort: () => ending.abort(),
  }
}
