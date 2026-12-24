import { z } from 'zod'

export const PHONE_HTTPS_PORT = 8444

const status = z.looseObject({
  BackendState: z.literal('Running'),
  Self: z.looseObject({ DNSName: z.string().min(1), UserID: z.number().optional(), Tags: z.array(z.string()).nullish(), TailscaleIPs: z.array(z.string()).min(1) }),
  User: z.record(z.string(), z.looseObject({ LoginName: z.string() })).nullish(),
})

const REFUSALS = {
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

export function phoneComputer(reported: unknown): { reason: Reason } | { name: string; login: string; addresses: string[] } {
  const read = status.safeParse(reported)
  if (!read.success) return { reason: 'no-tailscale' }
  const { Self: self, User: users } = read.data
  if (self.Tags?.length) return { reason: 'computer-tagged' }
  const login = Object.entries(users ?? {}).find(([id]) => Number(id) === self.UserID)?.[1].LoginName
  if (!login) return { reason: 'computer-no-login' }
  if (!/^[\x21-\x7e]+$/.test(login)) return { reason: 'login-not-plain' }
  return { name: self.DNSName.replace(/\.$/, ''), login, addresses: self.TailscaleIPs }
}

const refused = (reason: Reason) => ({ ok: false as const, reason, status: reason === 'wrong-host' ? 421 : 403, why: REFUSALS[reason] })

export function knock(request: { method: string | undefined; headers: Headers }, computer: ReturnType<typeof phoneComputer>): { ok: true; login: string } | ReturnType<typeof refused> {
  if ('reason' in computer) return refused(computer.reason)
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
