import type { Config, Secrets } from './config.ts'
import type { Line } from './doctor.ts'
import { connectorStates, PORTS } from './connect.ts'
import { CONNECTORS, type ConnectorsWith } from './connector-table.ts'
import { SLACK_PORT, slackHttpUsable } from './slack-transport.ts'

type Tunnelled = ConnectorsWith<{ tunnel: object }>
type TunnelRoute = { name: Tunnelled | 'hooks'; port: number; paths: string[]; reach: 'internet' | 'tailnet' }
type RouteState = 'internet' | 'tailnet' | 'closed'
type ServeStatus = {
  TCP?: Record<string, { TCPForward?: string }>
  Web?: Record<string, { Handlers?: Record<string, { Proxy?: string }> }>
  AllowFunnel?: Record<string, boolean>
}

const PUBLIC_PORT = 8443
const local = (port: number) => `127.0.0.1:${port}`
export const publicUrl = (dns: string | undefined, path: string) => dns ? `https://${dns.replace(/\.$/, '')}:${PUBLIC_PORT}${path}` : undefined
const target = (port: number, path: string) => `http://${local(port)}${path}`
const kageWeb = (s: ServeStatus) => Object.entries(s.Web ?? {}).find(([host]) => host.endsWith(`:${PUBLIC_PORT}`))
const funnelled = (s: ServeStatus) => { const web = kageWeb(s); return !!web && s.AllowFunnel?.[web[0]] === true }

const route = (name: Tunnelled, port: number): TunnelRoute => ({ name, port, paths: [...CONNECTORS[name].tunnel.paths], reach: CONNECTORS[name].tunnel.reach })

export function tunnelRoutes({ config, secrets }: { config: Config; secrets: Secrets }): TunnelRoute[] {
  const c = config.connectors, t = config.tripwires, on = connectorStates({ config, secrets })
  const routes: Record<Tunnelled | 'hooks', TunnelRoute | false> = {
    github: on.github.state === 'on' && route('github', c?.github?.port || PORTS.github),
    voice: on.voice.state === 'on' && route('voice', c?.voice?.port || PORTS.voice),
    hooks: !!t?.hookPort && t.on !== false && { name: 'hooks', port: t.hookPort, paths: ['/hook'], reach: 'internet' },
    meeting: on.meeting.state === 'on' && route('meeting', c?.meeting?.port || PORTS.meeting),
    siri: on.siri.state === 'on' && route('siri', c?.siri?.port || PORTS.siri),
    sms: on.sms.state === 'on' && route('sms', c?.sms?.port || PORTS.sms),
    slack: slackHttpUsable({ config, secrets }) && route('slack', SLACK_PORT),
  }
  return Object.values(routes).filter(r => r !== false)
}

function tailnetPorts(config: Config) {
  const ports: Record<ConnectorsWith<{ tunnel: { reach: 'tailnet' } }>, number> = {
    meeting: config.connectors?.meeting?.port || PORTS.meeting,
    siri: config.connectors?.siri?.port || PORTS.siri,
  }
  return Object.entries(ports).map(([name, port]) => ({ name, port }))
}

const TAILNET_PATH: Partial<Record<TunnelRoute['name'], string>> = { siri: '/ask', meeting: '/meeting' }

const CHECK_PATH = '/kage-funnel-check'
const GET_TAILSCALE = { url: 'https://tailscale.com/download', label: 'Get Tailscale' }

function ownership(settings: { config: Config }, status: unknown) {
  const s = (status ?? {}) as ServeStatus, handlers = kageWeb(s)?.[1].Handlers ?? {}
  const made = settings.config.tunnel?.targets ?? []
  const owned = (p: string, h: { Proxy?: string }) => p === CHECK_PATH || (made.includes(h.Proxy ?? '') && new URL(h.Proxy!).pathname === p)
  return { s, handlers, made, owned }
}

export function tunnelPlan(settings: { config: Config; secrets: Secrets }, now: { funnel: boolean; status: unknown }, to: 'on' | 'off') {
  const { s, handlers, owned } = ownership(settings, now.status)
  const wanted = to === 'on' ? tunnelRoutes(settings) : []
  const want = new Map(wanted.flatMap(r => r.reach === 'internet' ? r.paths.map(p => [p, target(r.port, p)] as const) : []))
  const funnelOn = funnelled(s)
  const foreign = Object.entries(handlers).filter(([p, h]) => !owned(p, h)).map(([p]) => p)
  const close = Object.entries(handlers).filter(([p, h]) => owned(p, h) && want.get(p) !== h.Proxy).map(([p]) => ['serve', `--https=${PUBLIC_PORT}`, `--set-path=${p}`, 'off'])
  const opens = Object.fromEntries(foreign.length || !now.funnel ? [] : [...want].filter(([p, t]) => handlers[p]?.Proxy !== t || !funnelOn))
  const open = Object.entries(opens).map(([p, t]) => ['funnel', '--bg', '--yes', `--https=${PUBLIC_PORT}`, `--set-path=${p}`, t])
  const tcp = tailnetPorts(settings.config).flatMap(({ name, port }) => {
    const want = wanted.some(r => r.name === name), forwarded = s.TCP?.[port]?.TCPForward === local(port)
    return want && !forwarded ? [['serve', '--bg', '--yes', `--tcp=${port}`, `tcp://${local(port)}`]] : !want && forwarded ? [['serve', `--tcp=${port}`, 'off']] : []
  })
  return { run: [...close, ...open, ...tcp], opens, foreign, waitsForFunnel: !now.funnel && want.size > 0 }
}

export function tunnelRecord(settings: { config: Config }, status: unknown, opened: Record<string, string>): string[] {
  const { handlers, made, owned } = ownership(settings, status)
  if (status === undefined) return [...new Set([...made, ...Object.values(opened)])]
  return Object.entries(handlers).filter(([p, h]) => p !== CHECK_PATH && (owned(p, h) || opened[p] === h.Proxy)).map(([, h]) => h.Proxy!)
}

export function routeStates(routes: TunnelRoute[], status: unknown) {
  const s = (status ?? {}) as ServeStatus
  const web = kageWeb(s)
  const funnel = funnelled(s)
  const state = (r: TunnelRoute): RouteState => {
    if (r.reach === 'tailnet') return s.TCP?.[r.port]?.TCPForward === local(r.port) ? 'tailnet' : 'closed'
    const served = r.paths.every(p => web?.[1].Handlers?.[p]?.Proxy === target(r.port, p))
    return !served ? 'closed' : funnel ? 'internet' : 'tailnet'
  }
  return routes.map(route => ({ route, state: state(route) }))
}

const list = (names: string[]) => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`

export function tunnelLines(f: { provider?: 'tailscale' | 'off'; installed: boolean; running: boolean; funnel: boolean; dns?: string; routes: TunnelRoute[]; status: unknown; foreign?: string[] }): Line[] {
  if (f.provider !== 'tailscale' || !f.routes.length) return []
  const closed = `${list(f.routes.map(r => r.name))} ${f.routes.length > 1 ? 'are' : 'is'} closed`
  if (!f.installed) return [{ kind: 'fail', text: `Tailscale is not installed, so ${closed}. Install it from https://tailscale.com/download, then run kage tunnel on.`, app: { say: `Tailscale is not installed, so ${closed}.`, fix: GET_TAILSCALE } }]
  if (!f.running) return [{ kind: 'fail', text: `Tailscale is stopped, so ${closed}. Run tailscale up, then kage tunnel on.`, app: { say: `Tailscale is signed out or stopped, so ${closed}. Sign in to Tailscale, then try again.`, fix: { run: 'tunnel' } } }]
  const host = (f.dns ?? '').replace(/\.$/, '')
  const foreign = f.foreign ?? []
  const exposed: Line[] = foreign.length && funnelled((f.status ?? {}) as ServeStatus)
    ? [{ kind: 'fail', text: `${list(foreign)} on port ${PUBLIC_PORT} ${foreign.length > 1 ? 'are' : 'is'} public, because Funnel is on for that port. Move ${foreign.length > 1 ? 'them' : 'it'} to another port, or run kage tunnel off.`, app: { say: 'Something Kage did not make is public through Tailscale. Move it to another port in Tailscale.' } }] : []
  return [...exposed, ...routeStates(f.routes, f.status).map(({ route: r, state }): Line =>
    state === 'closed' && r.reach === 'internet' && !f.funnel ? { kind: 'fail', text: `${r.name} is closed: Funnel is not allowed for this machine. Run kage tunnel on for the link that allows it.`, app: { say: `Tailscale does not allow a public address for this computer yet, so ${r.name} is closed.`, fix: { run: 'tunnel' } } }
    : state === 'closed' ? { kind: 'fail', text: `${r.name} is closed. Run kage tunnel on.`, app: { say: `The public address for ${r.name} is closed.`, fix: { run: 'tunnel' } } }
    : r.reach === 'tailnet' ? { kind: 'ok', text: `${r.name} is on your tailnet at http://${host}:${r.port}${TAILNET_PATH[r.name] ?? ''}` }
    : state === 'tailnet' ? { kind: 'fail', text: `${r.name} is on your tailnet only, and ${r.name === 'github' ? 'GitHub calls it' : 'its caller is'} from the internet. Allow Funnel for this machine in the Tailscale admin page, then run kage tunnel on.`, app: { say: `${r.name} is reachable only from your own devices. Tailscale must allow a public address for this computer.`, fix: { run: 'tunnel' } } }
    : { kind: 'ok', text: `${r.name} is public at https://${host}:${PUBLIC_PORT}${r.paths[0]}` })]
}

const stopped = (say: string, text: string, fix: NonNullable<Line['app']>['fix']): Line => ({ kind: 'fail', text, app: { say, ...fix && { fix } } })

export const appStopped = {
  missing: (text: string) => stopped('Tailscale is not on this computer. Kage needs it for a public address.', text, GET_TAILSCALE),
  signedOut: (text: string, platform: string) => platform === 'darwin'
    ? stopped('Tailscale is signed out or stopped. Sign in to it, then press Try again.', text, { run: 'tailscale' })
    : stopped('Tailscale is signed out or stopped. Sign in to it on this computer, then press Try again.', text, { run: 'tunnel' }),
  unread: (text: string) => stopped('Kage could not read what Tailscale is sharing, so it changed nothing.', text, { run: 'tunnel' }),
  blocked: (link: string | undefined) => stopped('Tailscale does not allow a public address for this computer yet. Allow it, then open the address again.', `funnel not allowed ${link ?? ''}`.trim(), { url: link ?? 'https://tailscale.com/kb/1223/funnel', label: link ? 'Allow it' : 'How to allow it' }),
}

export const appReady = (wanted: number): Line => ({ kind: 'ok', text: wanted ? 'The public address is open.' : 'This computer is ready for a public address. It opens once a connector that needs one is connected.' })
