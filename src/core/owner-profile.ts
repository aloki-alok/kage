export type Source = 'asked' | 'Slack profile' | 'WhatsApp' | 'learned' | 'this Mac'
export type FactKey = 'name' | 'home' | 'phone' | 'timezone' | 'language' | 'tone' | 'team' | 'words'
type Fact = { value: string; source: Source; at: number }
export type Profile = { facts: Partial<Record<FactKey, Fact>>; replies: number[] }

export const FACTS: Record<FactKey, string> = {
  name: 'Name', home: 'Home', phone: 'Phone', timezone: 'Time zone', language: 'Language', tone: 'How they like replies', team: 'Who they work with', words: 'Names and words',
}
const RANK: Record<Source, number> = { asked: 5, 'Slack profile': 4, WhatsApp: 3, learned: 2, 'this Mac': 1 }
const HIDDEN: FactKey[] = ['phone']
const MIN_REPLIES = 20
const SHARE = 0.1
const HALVE_AT = 1000

export const emptyProfile = (): Profile => ({ facts: {}, replies: new Array<number>(24).fill(0) })

const WORDS_KEPT = 80
const WORD_LONGEST = 40

function wordList(old: string, more: string): string {
  const words = `${old}, ${more}`.split(/[,\n\r\u2028\u2029]/).map(w => w.replace(/[\p{Cc}<>[\]]/gu, ' ').trim()).filter(w => w && w.length <= WORD_LONGEST)
  return words.filter((w, i) => words.findLastIndex(x => x.toLowerCase() === w.toLowerCase()) === i).slice(-WORDS_KEPT).join(', ')
}

function addWords(p: Profile, more: string, source: Source, at: number): Profile {
  const old = p.facts.words, value = wordList(old?.value ?? '', more)
  return value && value !== old?.value ? { ...p, facts: { ...p.facts, words: { value, source: old && RANK[old.source] > RANK[source] ? old.source : source, at } } } : p
}

export function record(p: Profile, key: FactKey, value: string, source: Source, at: number): Profile {
  if (key === 'words') return addWords(p, value, source, at)
  const old = p.facts[key]
  const clean = value.trim()
  if (!clean || (old && RANK[source] < RANK[old.source])) return p
  return { ...p, facts: { ...p.facts, [key]: { value: clean, source, at } } }
}

export function forget(p: Profile, key: FactKey): Profile {
  const { [key]: _, ...facts } = p.facts
  return { ...p, facts }
}

export const toAsk = (p: Profile, keys: readonly FactKey[]): FactKey[] => keys.filter(k => !p.facts[k])

export function parseProfile(raw: unknown): Profile {
  const out = emptyProfile()
  if (!raw || typeof raw !== 'object') return out
  const { facts, replies } = raw as { facts?: Record<string, Partial<Fact>>; replies?: unknown[] }
  for (const [k, f] of Object.entries(facts ?? {})) {
    if (k in FACTS && typeof f?.value === 'string' && f.source !== undefined && f.source in RANK && typeof f.at === 'number') out.facts[k as FactKey] = { value: f.value, source: f.source, at: f.at }
  }
  if (Array.isArray(replies)) for (let i = 0; i < 24; i++) { const n = Number(replies[i]); out.replies[i] = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0 }
  return out
}

export function hourIn(at: number, tz: string): number {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).formatToParts(at).find(x => x.type === 'hour')!.value)
}

export function noteReply(p: Profile, at: number, tz: string): Profile {
  let replies = p.replies.slice()
  replies[hourIn(at, tz)]!++
  if (replies.reduce((a, b) => a + b, 0) > HALVE_AT) replies = replies.map(n => Math.floor(n / 2))
  return { ...p, replies }
}

export function workWindow(p: Profile): boolean[] | undefined {
  const total = p.replies.reduce((a, b) => a + b, 0)
  if (total < MIN_REPLIES) return undefined
  return p.replies.map((_, h) => (p.replies[(h + 23) % 24]! + p.replies[h]! + p.replies[(h + 1) % 24]!) / total >= SHARE)
}

export function insideHours(p: Profile, now: number, tz: string): boolean {
  const w = workWindow(p)
  return !w || w[hourIn(now, tz)]!
}

export function ownerZone(p: Profile): string {
  return p.facts.timezone?.value ?? Intl.DateTimeFormat().resolvedOptions().timeZone
}

const pad = (h: number) => `${String(h % 24).padStart(2, '0')}:00`

function runs(w: boolean[]): string {
  if (w.every(Boolean)) return 'any hour'
  const out: string[] = []
  for (let h = 0; h < 24; h++) {
    if (!w[h] || w[(h + 23) % 24]) continue
    let e = h
    while (w[(e + 1) % 24]) e++
    out.push(`${pad(h)} to ${pad(e + 1)}`)
  }
  return out.join(', ')
}

export function profileBlock(p: Profile): string {
  const keys = Object.keys(FACTS) as FactKey[]
  const lines = keys.flatMap(k => {
    const f = p.facts[k]
    return f ? [`- ${FACTS[k]}: ${HIDDEN.includes(k) ? 'known' : f.value} (${f.source})`] : []
  })
  const w = workWindow(p)
  const missing = toAsk(p, keys.filter(k => k !== 'words')).map(k => FACTS[k].toLowerCase())
  return [
    'What Kage knows about the owner. Each fact says where it came from. Nothing else about them is known, so never assume it.',
    ...lines,
    w ? `- Working hours (learned from when they reply): ${runs(w)}, in their time zone` : '- Working hours: not learned yet',
    missing.length ? `Not known yet: ${missing.join(', ')}. When a task needs one, look for it first. Ask the owner once only if you cannot find it, then save it with the owner_profile tool.` : '',
  ].filter(Boolean).join('\n')
}

export function phoneOfJid(jid: string | undefined): string | undefined {
  const m = /^(\d{7,15})(?::\d+)?@(?:s\.whatsapp\.net|c\.us)$/.exec(jid ?? '')
  return m ? `+${m[1]}` : undefined
}

export const waitsForHours = (p: Profile, urgent: boolean, now: number): boolean => !urgent && !insideHours(p, now, ownerZone(p))

type SlackUser = { tz?: string; real_name?: string; locale?: string; profile?: { phone?: string; first_name?: string } }

export function slackFacts(u: SlackUser | undefined): [FactKey, string][] {
  if (!u) return []
  const raw = (u.profile?.phone ?? '').trim()
  const digits = raw.startsWith('+') ? raw.replace(/\D/g, '') : ''
  const name = u.profile?.first_name || u.real_name?.split(/\s+/)[0]
  const facts: [FactKey, string | undefined][] = [['name', name], ['timezone', u.tz], ['language', u.locale], ['phone', digits.length >= 7 ? `+${digits}` : undefined]]
  return facts.filter((f): f is [FactKey, string] => !!f[1])
}

export const prefill = (p: Profile, facts: [FactKey, string][], source: Source, at: number): Profile =>
  facts.reduce((acc, [k, v]) => record(acc, k, v, source, at), p)

export const offHours = (p: Profile, now: number): boolean | undefined => workWindow(p) ? !insideHours(p, now, ownerZone(p)) : undefined

const LIVE_MS = 5 * 60_000

export function ownerReplyAt(m: { ts: string; fromSocket?: true }, o: { replayed: boolean; now: number }): number | undefined {
  const at = Number(m.ts) * 1000
  return o.replayed || m.fromSocket || !(at > o.now - LIVE_MS) ? undefined : at
}
