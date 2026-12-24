import { z } from 'zod'
import { PHONE_HTTPS_PORT } from './phone-knock.ts'

const handler = z.looseObject({ Proxy: z.string().optional() })
const serveConfig = z.looseObject({
  TCP: z.record(z.string(), z.looseObject({ HTTPS: z.boolean().optional(), TCPForward: z.string().optional() })).nullish(),
  Web: z.record(z.string(), z.looseObject({ Handlers: z.record(z.string(), handler).nullish() })).nullish(),
  AllowFunnel: z.record(z.string(), z.boolean()).nullish(),
})
const served = serveConfig.extend({ Foreground: z.record(z.string(), serveConfig).nullish() })

type Config = z.infer<typeof serveConfig>
type PhoneRoute = { holder: 'free' | 'kage' | 'kage-old-name' | 'other' | 'unread'; funnel: boolean; forwarded: boolean; leads: boolean; replaceable?: number }

const onPort = ([host]: [string, unknown]) => host.endsWith(`:${PHONE_HTTPS_PORT}`)
const funnelled = (c: Config) => Object.entries(c.AllowFunnel ?? {}).filter(onPort).some(([, on]) => on)
const webOn = (c: Config) => Object.entries(c.Web ?? {}).filter(onPort)
const used = (c: Config) => !!c.TCP?.[PHONE_HTTPS_PORT] || webOn(c).length > 0
const targetOf = (port: number) => `http://127.0.0.1:${port}`

const forwardsTo = (c: Config, port: number) => Object.values(c.TCP ?? {})
  .some(t => new RegExp(`(^|/)(127\\.0\\.0\\.1|localhost|\\[::1\\]|0\\.0\\.0\\.0):${port}$`).test(t.TCPForward ?? ''))

function leadsOnlyTo(web: NonNullable<Config['Web']>[string], target: string): boolean {
  const handlers = Object.entries(web.Handlers ?? {})
  return handlers.length === 1 && handlers[0]?.[0] === '/' && handlers[0][1].Proxy === target
}

const underName = (c: Config, computer: string) => webOn(c).filter(([host]) => host === `${computer}:${PHONE_HTTPS_PORT}`)

function answering(c: Config, computer: string) {
  const present = underName(c, computer)
  return present.length ? present : webOn(c)
}

const leadsThere = (c: Config, computer: string, target: string) => !!c.TCP?.[PHONE_HTTPS_PORT]
  && answering(c, computer).some(([, entry]) => Object.values(entry.Handlers ?? {}).some(h => h.Proxy === target))

function held(c: Config, computer: string, target: string): PhoneRoute['holder'] {
  const tcp = c.TCP?.[PHONE_HTTPS_PORT], web = answering(c, computer)
  if (!tcp) return 'free'
  if (!tcp.HTTPS || tcp.TCPForward !== undefined || !web.length || !web.every(([, entry]) => leadsOnlyTo(entry, target))) return 'other'
  return underName(c, computer).length ? 'kage' : 'kage-old-name'
}

function plainTarget(c: Config, computer: string): number | undefined {
  const tcp = c.TCP?.[PHONE_HTTPS_PORT], [web, ...more] = webOn(c)
  if (!tcp?.HTTPS || tcp.TCPForward !== undefined || more.length || web?.[0] !== `${computer}:${PHONE_HTTPS_PORT}`) return undefined
  const [handler, ...others] = Object.entries(web[1].Handlers ?? {})
  if (others.length || handler?.[0] !== '/') return undefined
  const port = /^http:\/\/127\.0\.0\.1:(\d+)$/.exec(handler[1].Proxy ?? '')?.[1]
  return port === undefined ? undefined : Number(port)
}

export function phoneRoute(reported: unknown, computer: string, port: number): PhoneRoute {
  const read = served.safeParse(reported)
  if (!read.success) return { holder: 'unread', funnel: false, forwarded: false, leads: false }
  const background = read.data, foreground = Object.values(background.Foreground ?? {})
  const funnel = [background, ...foreground].some(funnelled)
  const forwarded = [background, ...foreground].some(c => forwardsTo(c, port))
  const leads = forwarded || [background, ...foreground].some(c => leadsThere(c, computer, targetOf(port)))
  if (foreground.some(used)) return { holder: 'other', funnel, forwarded, leads }
  const holder = held(background, computer, targetOf(port))
  const replaceable = holder === 'other' && !funnel ? plainTarget(background, computer) : undefined
  return { holder, funnel, forwarded, leads, ...replaceable !== undefined && { replaceable } }
}

export const serveOn = (port: number) => ['serve', '--bg', '--yes', `--https=${PHONE_HTTPS_PORT}`, targetOf(port)]
export const serveOff = ['serve', `--https=${PHONE_HTTPS_PORT}`, 'off']

export function servedPorts(reported: unknown): number[] {
  const read = served.safeParse(reported)
  if (!read.success) return []
  const configs: Config[] = [read.data, ...Object.values(read.data.Foreground ?? {})]
  const targets = configs.flatMap(c => [
    ...Object.values(c.Web ?? {}).flatMap(entry => Object.values(entry.Handlers ?? {}).map(h => h.Proxy ?? '')),
    ...Object.values(c.TCP ?? {}).map(t => t.TCPForward ?? ''),
  ])
  return targets.flatMap(target => /(?:127\.0\.0\.1|localhost|\[::1\]|0\.0\.0\.0):(\d+)/.exec(target)?.[1] ?? []).map(Number)
}
