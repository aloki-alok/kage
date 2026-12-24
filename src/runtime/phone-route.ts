import { PHONE_HTTPS_PORT, phoneComputer } from '../core/phone-knock.ts'
import { phoneRoute, serveOff, serveOn } from '../core/phone-serve.ts'
import { parsedJson } from './app-reply.ts'
import { tailscaleAsk, tailscaleRun } from './tailscale.ts'

export type Trouble = { problem: string; link?: string; unsafe?: boolean }

const STOP_MS = 4000
const PORT_HELD = `Something else on this computer uses port ${PHONE_HTTPS_PORT} in Tailscale, so Kage changed nothing.`
const FORWARDED = 'Tailscale has a TCP forward to the port Kage needs for phones, which would skip its identity check, so phones are off.'
const UNREAD = `Kage could not read what Tailscale shares on port ${PHONE_HTTPS_PORT}, so it changed nothing.`
export const NOT_REMOVED = 'Kage stopped listening to phones, but could not remove its address from Tailscale.'

const said = (e: unknown) => ['stdout', 'stderr'].map(k => String((e as Record<string, unknown>)[k] ?? '')).join('\n')
const linkIn = (text: string) => /https:\/\/login\.tailscale\.com\/\S+/.exec(text)?.[0]

export async function reported(bin: string, args: string[], withinMs: number): Promise<unknown> {
  try {
    return parsedJson(await tailscaleAsk(bin, args, withinMs) || '{}')
  } catch (e) {
    console.error('kage phone: tailscale', args.join(' '), 'failed:', (e as Error).message)
    return undefined
  }
}

type Opening = { bin: string; name: string; port: number; withinMs: number; stopped: () => boolean }

export async function openRoute({ bin, name, port, withinMs, stopped }: Opening): Promise<Trouble | undefined> {
  const route = phoneRoute(await reported(bin, ['serve', 'status', '--json'], withinMs), name, port)
  if (route.holder === 'unread') return { problem: UNREAD }
  if (route.forwarded) return { problem: FORWARDED, unsafe: true }
  if (route.funnel) return { problem: `Funnel is on for port ${PHONE_HTTPS_PORT}, which would make phones public, so Kage changed nothing.` }
  if (route.holder === 'other') return { problem: PORT_HELD }
  if (route.holder === 'kage' || stopped()) return undefined
  try {
    await tailscaleAsk(bin, serveOn(port), withinMs)
  } catch (e) {
    console.error('kage phone: tailscale serve failed:', said(e).trim())
    const link = linkIn(said(e))
    return { problem: 'Tailscale did not open the address for phones.', ...link !== undefined && { link } }
  }
}

export async function closeRoute(bin: string, name: string, port: number): Promise<Trouble | undefined> {
  const route = phoneRoute(await reported(bin, ['serve', 'status', '--json'], 30_000), name, port)
  if (route.holder === 'unread') return { problem: NOT_REMOVED }
  if (route.holder !== 'kage' && route.holder !== 'kage-old-name') return undefined
  try {
    if (route.holder === 'kage-old-name') await tailscaleAsk(bin, serveOn(port))
    await tailscaleAsk(bin, serveOff)
  } catch (e) {
    console.error('kage phone: tailscale serve off failed:', said(e).trim())
    return { problem: NOT_REMOVED }
  }
}

export function closeRouteNow(bin: string, port: number): boolean {
  const until = Date.now() + STOP_MS
  const run = (args: string[]) => tailscaleRun(bin, args, Math.max(1, until - Date.now()))
  try {
    const computer = phoneComputer(parsedJson(run(['status', '--json'])))
    if ('reason' in computer) return false
    const route = phoneRoute(parsedJson(run(['serve', 'status', '--json']) || '{}'), computer.name, port)
    if (route.holder === 'kage-old-name') run(serveOn(port))
    if (route.holder === 'kage' || route.holder === 'kage-old-name') run(serveOff)
    return route.holder !== 'unread'
  } catch (e) {
    console.error('kage phone: could not remove the address while stopping:', (e as Error).message)
    return false
  }
}
