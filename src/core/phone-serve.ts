import { z } from 'zod'
import { PHONE_HTTPS_PORT } from './phone-knock.ts'

export const PHONE_PORT = 8799

const handler = z.looseObject({ Proxy: z.string().optional() })
const serveConfig = z.looseObject({
  TCP: z.record(z.string(), z.looseObject({ HTTPS: z.boolean().optional(), TCPForward: z.string().optional() })).nullish(),
  Web: z.record(z.string(), z.looseObject({ Handlers: z.record(z.string(), handler).nullish() })).nullish(),
  AllowFunnel: z.record(z.string(), z.boolean()).nullish(),
})
const served = serveConfig.extend({ Foreground: z.record(z.string(), serveConfig).nullish() })

type Config = z.infer<typeof serveConfig>
type PhoneRoute = { holder: 'free' | 'kage' | 'other' | 'unread'; funnel: boolean }

const onPort = ([host]: [string, unknown]) => host.endsWith(`:${PHONE_HTTPS_PORT}`)
const funnelled = (c: Config) => Object.entries(c.AllowFunnel ?? {}).filter(onPort).some(([, on]) => on)
const used = (c: Config) => !!c.TCP?.[PHONE_HTTPS_PORT] || Object.entries(c.Web ?? {}).some(onPort)

function ours(c: Config, computer: string, target: string): boolean {
  const tcp = c.TCP?.[PHONE_HTTPS_PORT], web = Object.entries(c.Web ?? {}).filter(onPort)
  if (!tcp?.HTTPS || tcp.TCPForward !== undefined || web.length !== 1 || web[0]?.[0] !== `${computer}:${PHONE_HTTPS_PORT}`) return false
  const handlers = Object.entries(web[0][1].Handlers ?? {})
  return handlers.length === 1 && handlers[0]?.[0] === '/' && handlers[0][1].Proxy === target
}

const targetOf = (port: number) => `http://127.0.0.1:${port}`

export function phoneRoute(reported: unknown, computer: string, port: number): PhoneRoute {
  const read = served.safeParse(reported)
  if (!read.success) return { holder: 'unread', funnel: false }
  const background = read.data, foreground = Object.values(background.Foreground ?? {})
  const funnel = [background, ...foreground].some(funnelled)
  if (foreground.some(used)) return { holder: 'other', funnel }
  if (!used(background)) return { holder: 'free', funnel }
  return { holder: ours(background, computer, targetOf(port)) ? 'kage' : 'other', funnel }
}

export const serveOn = (port: number) => ['serve', '--bg', '--yes', `--https=${PHONE_HTTPS_PORT}`, targetOf(port)]
export const serveOff = ['serve', `--https=${PHONE_HTTPS_PORT}`, 'off']
