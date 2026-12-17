export const typedInTerminal = (text: string) => `From the owner, typed in the terminal: ${text}`
export const typedInApp = (text: string) => `From the owner, typed in the Kage app: ${text}`
export const TYPED_BY_OWNER = 'From the owner, typed in the (?:terminal|Kage app)'
export const HEARD_BY_SIRI = 'From Siri, heard, not typed: '
export type Task = {
  type: 'task'
  content: string
  fromOwner: boolean
  meta: { channel: string; thread_ts: string; place: string; permalink: string }
  origin: { channel: string; ts: string; thread?: string }
  source?: string
  job?: string
  checkAt?: number
  agent?: { app: string; tag?: string; person?: string }
  trusted?: string
  outsider?: string
  guest?: string
  asOwner?: 'thread' | 'chat'
  scheduled?: true
  replayed?: true
  handoff?: { chain: string; message: string; hops: number }
  need?: { name: string; id: string }
  deltaOf?: string
  threadMark?: string
}
