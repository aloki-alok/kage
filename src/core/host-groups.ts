import { portOf, type Kind, type Proc, type Socket } from './host-procs.ts'

export type ResourceReading = { monoMs: number; procs: Proc[]; cpuSeconds: Record<string, number>; folders: Record<number, string>; sockets: Socket[] }
type Identity = { pid: number; startedAt: string }
export type Activity = { state: 'observed' | 'none' | 'unknown'; windowMs: number; text: string }
export type ResourceGroup = {
  kind: Kind
  name: string
  evidence: string[]
  parent?: { name: string; pid: number; inferred: true }
  processes: Identity[]
  residentBytes: number
  cpuPercentOfOneCpu?: number
  startedAt: string
  folder?: string
  listening: number[]
  clients: number
  activity: Activity
  restart?: { gone: Identity; seen: Identity; text: string }
}

const MAX_DEPTH = 64
const BY_NAME = new Set<Kind>(['container-engine', 'app'])
const idOf = (p: Identity) => `${p.pid}@${p.startedAt}`

function anchorOf(p: Proc | undefined, byPid: Map<number, Proc>): Proc | undefined {
  const seen = new Set<number>()
  let nearest: Proc | undefined
  for (let cur = p, depth = 0; cur && depth < MAX_DEPTH && !seen.has(cur.pid); depth++) {
    if (cur.label.kind === 'container-engine') return cur
    if (cur.label.kind !== 'process') nearest ??= cur
    seen.add(cur.pid)
    cur = byPid.get(cur.ppid)
  }
  return nearest
}

type Draft = { anchor?: Proc; members: Proc[] }

function drafts(r: ResourceReading): Map<string, Draft> {
  const byPid = new Map(r.procs.map(p => [p.pid, p]))
  const out = new Map<string, Draft>()
  for (const p of r.procs) {
    const anchor = anchorOf(p, byPid)
    const key = !anchor ? `process:${p.label.name}` : BY_NAME.has(anchor.label.kind) ? `${anchor.label.kind}:${anchor.label.name}` : `${anchor.label.kind}:${idOf(anchor)}`
    const d = out.get(key) ?? (out.set(key, { ...anchor && { anchor }, members: [] }), out.get(key)!)
    d.members.push(p)
  }
  return out
}

function activity(members: Proc[], cur: ResourceReading, prev: ResourceReading | undefined): { activity: Activity; cpu?: number } {
  const windowMs = prev ? cur.monoMs - prev.monoMs : 0
  const both = prev ? members.map(idOf).filter(id => cur.cpuSeconds[id] !== undefined && prev.cpuSeconds[id] !== undefined) : []
  if (!prev || !both.length || windowMs <= 0) return { activity: { state: 'unknown', windowMs, text: 'activity unknown: no earlier sample of these processes' } }
  const used = both.reduce((s, id) => s + Math.max(0, cur.cpuSeconds[id]! - prev.cpuSeconds[id]!), 0)
  const secs = (windowMs / 1000).toFixed(1)
  const cpu = used / (windowMs / 1000) * 100
  return used > 0
    ? { activity: { state: 'observed', windowMs, text: `activity observed: ${Math.round(used * 1000)} ms of CPU in ${secs} s` }, cpu }
    : { activity: { state: 'none', windowMs, text: `no activity observed in ${secs} s (not proof it is unused)` }, cpu }
}

function network(members: Proc[], sockets: Socket[]) {
  const pids = new Set(members.map(m => m.pid))
  const own = sockets.filter(s => pids.has(s.pid))
  const listening = [...new Set(own.filter(s => s.state === 'LISTEN').map(s => portOf(s.local)))].sort((a, b) => a - b)
  const clients = own.filter(s => s.state === 'ESTABLISHED' && listening.includes(portOf(s.local))).length
  return { listening, clients }
}

function build(d: Draft, cur: ResourceReading, prev: ResourceReading | undefined, byPid: Map<number, Proc>): ResourceGroup {
  const head = d.anchor ?? d.members[0]!
  const parent = d.anchor && anchorOf(byPid.get(d.anchor.ppid), byPid)
  const { activity: act, cpu } = activity(d.members, cur, prev)
  const net = network(d.members, cur.sockets)
  const evidence = [head.label.evidence]
  if (parent) evidence.push(`started under ${parent.label.name} ${parent.pid} (inferred from parent processes; no session record)`)
  if (net.clients) evidence.push(`${net.clients} client connection${net.clients === 1 ? '' : 's'} (connected, not proof of requests)`)
  const folder = d.anchor ? cur.folders[d.anchor.pid] : undefined
  return {
    kind: head.label.kind, name: head.label.name, evidence,
    ...parent && { parent: { name: parent.label.name, pid: parent.pid, inferred: true as const } },
    processes: d.members.map(m => ({ pid: m.pid, startedAt: m.startedAt })),
    residentBytes: d.members.reduce((s, m) => s + m.residentBytes, 0),
    ...cpu !== undefined && { cpuPercentOfOneCpu: cpu },
    startedAt: d.members.map(m => m.startedAt).sort()[0]!,
    ...folder && { folder }, ...net, activity: act,
  }
}

const stable = (g: ResourceGroup) => g.kind === 'process' ? undefined : `${g.kind}:${g.name}:${g.folder ?? ''}`

function markRestarts(now: ResourceGroup[], before: ResourceGroup[]) {
  const count = (list: ResourceGroup[], k: string) => list.filter(g => stable(g) === k).length
  for (const g of now) {
    const k = stable(g)
    if (!k || count(now, k) !== 1 || count(before, k) !== 1) continue
    const old = before.find(b => stable(b) === k)!
    const ids = new Set(g.processes.map(idOf))
    if (old.processes.some(p => ids.has(idOf(p)))) continue
    g.restart = { gone: old.processes[0]!, seen: g.processes[0]!, text: 'possible restart: the earlier processes are gone and a matching one appeared; who restarted it is unknown' }
  }
}

function groupsOf(cur: ResourceReading, prev: ResourceReading | undefined): ResourceGroup[] {
  const byPid = new Map(cur.procs.map(p => [p.pid, p]))
  return [...drafts(cur).values()].map(d => build(d, cur, prev, byPid)).filter(g => g.residentBytes > 0)
}

export function resourceGroups(cur: ResourceReading, prev?: ResourceReading): ResourceGroup[] {
  const now = groupsOf(cur, prev)
  if (prev) markRestarts(now, groupsOf(prev, undefined))
  return now.sort((a, b) => b.residentBytes - a.residentBytes)
}
