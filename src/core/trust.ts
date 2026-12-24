import { ADDED_BY_KAGE } from './chat.ts'
import { spokenIn } from './talk.ts'
import { cardAnswer } from './gate.ts'
import { openWaiting } from './ledgers.ts'
import { TYPED_BY_OWNER } from './task.ts'
import { oneLine } from './text.ts'

export type TrustMode = 'off' | 'shadow' | 'on'

const LEARNABLE = ['prod-read', 'site-read', 'repo-read', 'step']
const NEVER_LEARN = ['ssm-relay', 'money', 'delete', 'send-outside', 'prod-deploy', 'prod-write', 'prod-shell', 'secret', 'product', 'owner-shell']
export const ASK_KINDS = [...LEARNABLE, ...NEVER_LEARN]
export const isLearnable = (kind: string) => LEARNABLE.includes(kind)

export type TrustLine = { id: string; who: string; kind: string; reach: string; answer: 'yes' | 'no'; once: boolean; link: string; at: string; state: 'live' | 'revoked' }
export type AskRef = { who: string; kind: string; reach: string }
const URLISH = /^[a-z][a-z+.-]*:\/\//i

function parsedUrl(text: string): URL | undefined {
  try { const u = new URL(URLISH.test(text) ? text : `https://${text}`); return u.username || u.password ? undefined : u } catch { return undefined }
}

function siteForm(reach: string): string | undefined {
  const text = reach.trim()
  if (/\s/.test(text)) return undefined
  const host = parsedUrl(text)?.hostname.toLowerCase()
  return host?.includes('.') ? host : undefined
}

const SEGMENT = /^[\w.-]+$/

function repoForm(reach: string): string | undefined {
  const text = reach.trim().replace(/^git@([^:/@]+):/, 'https://$1/')
  if (/\s/.test(text) || text.split(/[/?#]/).includes('..')) return undefined
  const bare = !URLISH.test(text) && !text.split('/')[0]!.includes('.')
  if (bare && text.split('/').filter(Boolean).length !== 2) return undefined
  const url = parsedUrl(bare ? `github.com/${text}` : text)
  const [owner, name] = url?.pathname.split('/').filter(Boolean) ?? []
  const repo = name?.replace(/\.git$/, '')
  return url && owner && repo && SEGMENT.test(owner) && SEGMENT.test(repo) && repo !== '..' ? `${url.hostname}/${owner}/${repo}`.toLowerCase() : undefined
}

const PINNED_STEP = /^[^\s@]{1,150}@[0-9a-f]{12}$/
const stepFolder = (reach: string) => /^[\w./~*-]{1,200}$/.test(reach) && reach.includes('*') && !reach.includes('**') && reach.slice(0, reach.indexOf('*')).split('/').filter(x => x && x !== '~').length >= 2

export const reachForm = (kind: string, reach: string): string | undefined =>
  kind === 'site-read' ? siteForm(reach) : kind === 'repo-read' ? repoForm(reach) : kind === 'step' ? (PINNED_STEP.test(reach.trim()) || stepFolder(reach.trim()) ? reach.trim() : undefined) : oneLine(reach)

export type Decision = { do: 'go' | 'no'; line: TrustLine } | { do: 'ask'; why: 'never-learn' | 'unknown-kind' | 'no-line' }

export function decide(lines: TrustLine[], ask: AskRef): Decision {
  if (NEVER_LEARN.includes(ask.kind)) return { do: 'ask', why: 'never-learn' }
  if (!isLearnable(ask.kind)) return { do: 'ask', why: 'unknown-kind' }
  const mine = lines.filter(l => l.state === 'live' && l.who === ask.who && l.kind === ask.kind && (reachForm(l.kind, l.reach) ?? l.reach) === ask.reach)
  const no = mine.find(l => l.answer === 'no')
  if (no) return { do: 'no', line: no }
  const yes = mine.find(l => l.answer === 'yes' && !l.once)
  return yes ? { do: 'go', line: yes } : { do: 'ask', why: 'no-line' }
}

type OpenAsk = AskRef & { thread: string; would: string; what: string }

export const openTypedAsks = (waitingTsv: string, thread: string): OpenAsk[] =>
  openWaiting(waitingTsv).filter(i => i.thread === thread && i.kind && i.reach && i.who).map(i => ({ thread, who: i.who!, kind: i.kind!, reach: i.reach!, would: i.would ?? '', what: i.what }))

const OWNER_PREFIX = new RegExp(`^(?:Task from [^:\\n]*|${TYPED_BY_OWNER}): `)

export function ownerWords(content: string): string | undefined {
  const spoken = spokenIn(content), prefix = OWNER_PREFIX.exec(content)
  if (spoken !== undefined) return spoken
  return prefix ? content.slice(prefix[0].length).split(ADDED_BY_KAGE)[0]!.split('\n').filter(line => !line.startsWith('> ')).join('\n') : undefined
}

const PLAIN_ANSWER = /^(y|yes|ok|okay|sure|approve|approved|go|n|no|deny)(?:[,. ]+once)?[.!]?$/i

export function answerLines(asks: AskRef[], words: string): (AskRef & { answer: 'yes' | 'no'; once: boolean })[] {
  const plain = words.replaceAll('`', '').trim()
  const [ask] = asks
  if (asks.length !== 1 || !ask || !isLearnable(ask.kind) || !PLAIN_ANSWER.test(plain)) return []
  const answer = cardAnswer(plain)
  if (!answer) return []
  return [{ who: ask.who, kind: ask.kind, reach: ask.reach, answer, once: answer === 'yes' && /\bonce\b/i.test(plain) }]
}

const PROPOSE_AFTER = 3, PROPOSE_DAYS = 14, DAY = 86_400_000
const PASTE_SAFE = /^[\w./~@*:-]+$/
const tripleOf = (a: AskRef) => `${a.who}\t${a.kind}\t${a.reach}`

export function proposals(lines: TrustLine[], proposed: string, now: number): AskRef[] {
  const done = new Set(proposed.split('\n').filter(Boolean).map(l => l.split('\t').slice(-3).join('\t')))
  const settled = new Set(lines.filter(l => !(l.answer === 'yes' && l.once)).map(tripleOf))
  const counts = new Map<string, { ask: AskRef; n: number }>()
  for (const l of lines.filter(l => l.answer === 'yes' && l.once && isLearnable(l.kind) && now - Date.parse(l.at) <= PROPOSE_DAYS * DAY)) {
    const k = tripleOf(l), c = counts.get(k) ?? { ask: { who: l.who, kind: l.kind, reach: l.reach }, n: 0 }
    counts.set(k, { ...c, n: c.n + 1 })
  }
  return [...counts.entries()].filter(([k, c]) => c.n >= PROPOSE_AFTER && !settled.has(k) && !done.has(k) && PASTE_SAFE.test(c.ask.reach)).map(([, c]) => c.ask)
}

export const proposalLine = (ps: AskRef[]) => ps.length ? [`*You said yes once to each of these ${PROPOSE_AFTER} times or more (${ps.length})*`, ...ps.map(p => `• <@${p.who}> ${p.kind} on ${oneLine(p.reach)}: \`kage trust add ${p.who} ${p.kind} ${oneLine(p.reach)}\``), 'Each is proposed once. Nothing is saved until you run the command.'].join('\n') : undefined

export const savedLine = (a: AskRef) => `A yes saves this for <@${a.who}>: ${a.kind} on ${a.reach}, from now on. Say "yes once" to keep it to this time.`

export function receiptLine(steps: string[][]): string | undefined {
  if (!steps.length) return undefined
  const rows = steps.map(([, who = '', kind = '', reach = '', line = '']) => `• <@${who}> ${oneLine(kind)} ${oneLine(reach).slice(0, 80)} (line ${oneLine(line)})`)
  return [`*Steps Kage took on its own (${steps.length})*`, ...rows, 'Each went ahead because of the line named. `kage trust revoke <id>` takes one back.'].join('\n')
}

export function trustTable(lines: TrustLine[]): string {
  const shown = lines.filter(l => l.state !== 'revoked')
  if (!shown.length) return '(no lines)'
  return shown.map(l => [l.id, l.who, l.kind, l.reach, l.once ? `${l.answer} once` : l.answer, l.state, l.at.slice(0, 10)].map((c, i) => c.padEnd([5, 12, 12, 24, 9, 9, 0][i]!)).join(' ').trimEnd()).join('\n')
}
