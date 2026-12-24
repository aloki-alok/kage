import type { HostSnapshot, Metric, Probe } from './host.ts'
import type { ResourceGroup } from './host-groups.ts'
import type { ContainerRow } from './host-containers.ts'

type MemSort = 'memory' | 'cpu'
export type MemMode = 'show' | 'watch'
export type MemArgs = { sort: MemSort; limit: number; intervalMs: number }
type MemView = { snap: HostSnapshot; groups: ResourceGroup[]; containers: ContainerRow[]; failed: Probe[]; home: string; width: number; sort: MemSort; limit: number }

const DEFAULT: MemArgs = { sort: 'memory', limit: 8, intervalMs: 5000 }
const MAX_LIMIT = 100
const MIN_INTERVAL_MS = 1000
const MAX_INTERVAL_MS = 3600_000
const TOP_CONTAINERS = 5
const SORTS: readonly MemSort[] = ['memory', 'cpu']
const isSort = (v: string): v is MemSort => (SORTS as readonly string[]).includes(v)

function intervalOf(text: string): number | undefined {
  const m = /^(\d+)(s|m)?$/.exec(text)
  if (!m) return undefined
  const ms = Number(m[1]) * (m[2] === 'm' ? 60_000 : 1000)
  return ms >= MIN_INTERVAL_MS && ms <= MAX_INTERVAL_MS ? ms : undefined
}

export function memArgs(args: string[], mode: MemMode): MemArgs | { error: string } {
  const got = { ...DEFAULT }
  for (let i = 0; i < args.length; i++) {
    const flag = args[i]!, value = args[i + 1]
    if (flag === '--sort' && value !== undefined && isSort(value)) got.sort = value
    else if (flag === '--sort') return { error: '--sort takes memory or cpu' }
    else if (flag === '--limit' && /^\d+$/.test(value ?? '') && Number(value) >= 1 && Number(value) <= MAX_LIMIT) got.limit = Number(value)
    else if (flag === '--limit') return { error: `--limit takes a number from 1 to ${MAX_LIMIT}` }
    else if (flag === '--interval' && mode === 'watch' && intervalOf(value ?? '') !== undefined) got.intervalMs = intervalOf(value!)!
    else if (flag === '--interval' && mode === 'watch') return { error: '--interval takes seconds or minutes from 1s to 60m, such as 5s or 2m' }
    else return { error: `kage mem ${mode} takes ${mode === 'watch' ? '--sort, --limit or --interval' : '--sort, --limit, --json or --jq'}, not ${flag}` }
    i++
  }
  return got
}

export function ranked(groups: readonly ResourceGroup[], sort: MemSort, limit: number): ResourceGroup[] {
  const key = (g: ResourceGroup) => sort === 'memory' ? g.residentBytes : g.cpuPercentOfOneCpu ?? -1
  return [...groups].sort((a, b) => key(b) - key(a) || b.residentBytes - a.residentBytes).slice(0, limit)
}

const size = (n: number) => n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1)} GiB` : `${Math.round(n / 1024 ** 2)} MiB`
const shown = (m: Metric, fmt: (n: number) => string) => m.value === undefined ? `unknown (${m.missing})` : fmt(m.value)
const cpuCell = (n: number | undefined) => n === undefined ? '   ?' : `${Math.round(n)}%`.padStart(4)
const VERDICT: Record<HostSnapshot['pressure']['level'], string> = {
  normal: 'No pressure observed', elevated: 'Pressure observed', critical: 'Severe pressure observed', unknown: 'Not enough data to judge pressure',
}

function hostLines(snap: HostSnapshot): string[] {
  const m = snap.metrics
  const because = snap.pressure.because.length ? `: ${snap.pressure.because.join(', ')}` : ''
  return [
    `${VERDICT[snap.pressure.level]} on ${snap.host}, over ${(snap.intervalMs / 1000).toFixed(1)} s${because}.${snap.status === 'ok' ? '' : ` Some readings are missing (${snap.status}).`}`, '',
    `  RAM free     ${shown(m.availableRam, size)} of ${shown(m.totalRam, size)}${m.compressedRam.value ? `, ${size(m.compressedRam.value)} compressed` : ''}`,
    `  Swapping     in ${shown(m.swapInRate, n => `${size(n)}/s`)}, out ${shown(m.swapOutRate, n => `${size(n)}/s`)}`,
    `  Swap used    ${shown(m.swapUsed, size)} (used swap alone is not pressure)`,
    `  CPU          ${shown(m.cpuBusy, n => `${Math.round(n)}% of ${m.logicalCpus.value ?? '?'} logical CPUs`)}, load ${shown(m.load1, n => n.toFixed(2))}`,
    `  Disk         read ${shown(m.diskReadRate, n => `${size(n)}/s`)}, write ${shown(m.diskWriteRate, n => `${size(n)}/s`)}, ${shown(m.freeDisk, size)} free on ${snap.dataVolume}`,
  ]
}

function groupLines(g: ResourceGroup, home: string): string[] {
  const place = (folder: string) => folder.startsWith(`${home}/`) ? `~${folder.slice(home.length)}` : folder
  const pids = g.processes.length === 1 ? `pid ${g.processes[0]!.pid}` : `${g.processes.length} processes`
  const where = [g.folder && place(g.folder), g.listening.length && `port ${g.listening.join(', ')}`, g.parent && `under ${g.parent.name} ${g.parent.pid}`].filter(Boolean).join(' · ')
  const lines = [`  ${size(g.residentBytes).padStart(9)} ${cpuCell(g.cpuPercentOfOneCpu)}  ${g.name}  ${pids}${where ? `  ${where}` : ''}`, `                  ${g.activity.text}`]
  if (g.clients) lines.push(`                  ${g.clients} client connection${g.clients === 1 ? '' : 's'}, connected, not proof of requests`)
  if (g.restart) lines.push(`                  ${g.restart.text}`)
  return lines
}

function containerLines(inside: ContainerRow[]): string[] {
  if (!inside.length) return []
  return ['', `  Containers (already inside ${inside[0]!.countedIn}, not added again)`, ...inside.slice(0, TOP_CONTAINERS).map(c =>
    `  ${(c.memoryBytes === undefined ? '?' : size(c.memoryBytes)).padStart(9)} ${cpuCell(c.cpuPercentOfOneCpu)}  ${c.name}  ${c.engine} ${c.id}${c.ports.length ? `  port ${c.ports.join(', ')}` : ''}${c.restarts ? `  restarted ${c.restarts} times` : ''}`)]
}

const clip = (line: string, width: number) => line.length <= width ? line : `${line.slice(0, Math.max(0, width - 1))}…`

export function memLines(v: MemView): string[] {
  const order = v.sort === 'memory' ? 'by resident memory' : 'by CPU'
  return [
    ...hostLines(v.snap), '',
    `  Apps, tools and sessions ${order} (CPU is % of one core)`,
    ...ranked(v.groups, v.sort, v.limit).flatMap(g => groupLines(g, v.home)),
    ...containerLines(v.containers),
    ...v.failed.flatMap(p => ['', `  ${p.name} failed: ${p.error}`]),
    '', '  Labels come from process names and known tools; parent links are inferred. Nothing here was stopped.',
  ].map(l => clip(l, v.width))
}
