import type { TailscaleWait } from './app-contract.ts'
import { z } from 'zod'

export const PHONE_HTTPS_PORT = 8444

const status = z.looseObject({
  BackendState: z.literal('Running'),
  TUN: z.boolean().optional(),
  Self: z.looseObject({ DNSName: z.string().min(1), UserID: z.number().optional(), Tags: z.array(z.string()).nullish(), TailscaleIPs: z.array(z.string()).min(1) }),
  User: z.record(z.string(), z.looseObject({ LoginName: z.string() })).nullish(),
})

const REFUSALS = {
  'userspace': 'Tailscale on this computer runs in userspace mode, so Kage cannot keep phones safe and leaves them off.',
  'no-tailscale': 'Tailscale is not running and signed in on this computer.',
  'computer-tagged': 'This computer is tagged in Tailscale, so it has no owner. Phones need a computer signed in as you.',
  'computer-no-login': 'Tailscale does not say who this computer belongs to.',
  'login-not-plain': 'Your Tailscale login has letters that Kage cannot compare safely.',
  'public-request': 'This request came from the public internet.',
  'wrong-host': 'This is not the address for phones.',
  'no-login': 'Tailscale did not say who is asking. A tagged phone cannot be added.',
  'other-login': 'Use the same Tailscale account on your phone as on your computer.',
  'wrong-origin': 'Only Kage itself may do this.',
  'this-computer': 'Phones connect from another device, not from this computer.',
} as const

type Reason = keyof typeof REFUSALS
type Headers = Record<string, string | string[] | undefined>

export type Owner = { id: number; login: string; name: string }
type Computer = { reason: Reason; owner?: Owner; waits?: TailscaleWait } | { id: number; name: string; login: string; addresses: string[]; userspace: boolean }

const signedIn = z.looseObject({
  BackendState: z.enum(['Running', 'Stopped']),
  Self: z.looseObject({ DNSName: z.string().min(1), UserID: z.number() }),
  User: z.record(z.string(), z.looseObject({ LoginName: z.string() })),
})

const WAITS: Record<string, TailscaleWait | undefined> = { Stopped: 'off', NeedsLogin: 'signed-out', NeedsMachineAuth: 'needs-approval', Starting: undefined }
const backend = z.looseObject({ BackendState: z.enum(['Stopped', 'NeedsLogin', 'NeedsMachineAuth', 'Starting']) })

function tailscaleWaits(reported: unknown): TailscaleWait | undefined {
  const read = backend.safeParse(reported)
  return read.success ? WAITS[read.data.BackendState] : 'unknown'
}

const plainName = (dns: string) => dns.replace(/\.$/, '')
const loginOf = (users: Record<string, { LoginName: string }> | null | undefined, id: number | undefined) => Object.entries(users ?? {}).find(([key]) => Number(key) === id)?.[1].LoginName

export function phoneComputer(reported: unknown): Computer {
  const read = status.safeParse(reported)
  if (!read.success) {
    const stopped = signedIn.safeParse(reported).data
    const login = stopped && loginOf(stopped.User, stopped.Self.UserID), waits = tailscaleWaits(reported)
    return { reason: 'no-tailscale', ...waits && { waits }, ...stopped && login && { owner: { id: stopped.Self.UserID, login, name: plainName(stopped.Self.DNSName) } } }
  }
  const { Self: self, User: users } = read.data
  if (self.Tags?.length) return { reason: 'computer-tagged' }
  const id = self.UserID, login = loginOf(users, id)
  if (id === undefined || !login) return { reason: 'computer-no-login' }
  if (!/^[\x21-\x7e]+$/.test(login)) return { reason: 'login-not-plain' }
  return { id, name: plainName(self.DNSName), login, addresses: self.TailscaleIPs, userspace: read.data.TUN !== true }
}

export const ownerOf = (computer: Computer): Owner | undefined => 'reason' in computer ? computer.owner : { id: computer.id, login: computer.login, name: computer.name }

export const sameAccount = (kept: Owner, now: Owner) => !kept.login || (kept.id === now.id && kept.login === now.login)

export const PHONE_TOLD = {
  'tailscale-not-ready': { status: 503, error: 'Tailscale on your computer is starting or signed out. Open Tailscale there, then try again.' },
  'other-account': { status: 403, error: 'This phone uses a different Tailscale account.' },
  'phones-off': { status: 503, error: 'Phones are off on your computer. Turn them on in Kage there.' },
  'phones-stuck': { status: 503, error: 'Phones are not working on your computer. Check Kage there.' },
  'list-damaged': { status: 503, error: 'Kage cannot read its list of phones. Check Kage on your computer.' },
} as const

export const whyNot = (reason: Reason) => REFUSALS[reason]

const refused = (reason: Reason) => ({ ok: false as const, reason, status: reason === 'wrong-host' ? 421 : 403, why: REFUSALS[reason] })

export function knock(request: { method: string | undefined; headers: Headers }, computer: ReturnType<typeof phoneComputer>): { ok: true; login: string } | ReturnType<typeof refused> {
  if ('reason' in computer) return refused(computer.reason)
  if (computer.userspace) return refused('userspace')
  const { headers, method } = request
  if (headers['tailscale-funnel-request'] !== undefined) return refused('public-request')
  const host = `${computer.name}:${PHONE_HTTPS_PORT}`
  if (headers.host !== host) return refused('wrong-host')
  const login = headers['tailscale-user-login']
  if (typeof login !== 'string' || !login) return refused('no-login')
  if (login !== computer.login) return refused('other-login')
  const from = headers['x-forwarded-for']
  if (typeof from !== 'string' || !from || computer.addresses.includes(from)) return refused('this-computer')
  const reads = method === 'GET' || method === 'HEAD'
  const fromKage = headers.origin === `https://${host}` || (reads && headers.origin === undefined)
  return fromKage ? { ok: true, login } : refused('wrong-origin')
}
