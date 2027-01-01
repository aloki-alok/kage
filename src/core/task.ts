import type { Why } from './rerun.ts'
export const typedInTerminal = (text: string) => `From the owner, typed in the terminal: ${text}`
export const typedInApp = (text: string) => `From the owner, typed in the Kage app: ${text}`
export const TYPED_BY_OWNER = 'From the owner, typed in the (?:terminal|Kage app)'
export const APPROVAL_ANSWER = 'Approval answer:'
export const PASSED_ON = 'From the owner, passed on by Kage: '
export const HEARD_BY_SIRI = 'From Siri, heard, not typed: '
export const ACT_WITHIN_MS = 60 * 60_000
export const OWNER_DM_WITHIN_MS = 12 * ACT_WITHIN_MS
export const withoutQuotes = (text: string) => text.replace(/```[\s\S]*?(?:```|$)/g, '').split(/^(?:&gt;|>){3}/m)[0]!.split('\n').filter(line => !/^\s*(?:&gt;|>)/.test(line)).join('\n').trim()
export type Task = {
  type: 'task'
  content: string
  fromOwner: boolean
  said?: string
  from?: string
  meta: { channel: string; thread_ts: string; place: string; permalink: string }
  origin: { channel: string; ts: string; thread?: string }
  source?: string
  job?: string
  checkAt?: number
  ownerAnswer?: true
  agent?: { app: string; tag?: string; person?: string }
  trusted?: string
  outsider?: string
  relayed?: 'github'
  guest?: string
  asOwner?: 'thread' | 'chat'
  scheduled?: true
  ownerJob?: true
  once?: true
  due?: true
  replayed?: true
  resumed?: true
  rerun?: Why
  nudged?: true
  handoff?: { chain: string; message: string; hops: number }
  need?: { name: string; id: string }
  handover?: { id: string; name: string; back?: string; noticed?: true }
  oneAnswer?: true
  onComputer?: true
  answers?: string
  deltaOf?: string
  past?: string
  threadMark?: string
  id?: string
  reached?: 'claude' | 'tools'
  since?: number
}
