import { readFile, readlink } from 'node:fs/promises'
import { resourceGroups, type ResourceReading } from '../core/host-groups.ts'
import { containerRows, INSPECT_FORMAT, parseInspect, parseStats, STATS_FORMAT, type ContainerRow, type Engine } from '../core/host-containers.ts'
import { cpuSeconds, labelOf, lsofSockets, procStatTicks, type Proc, type Socket } from '../core/host-procs.ts'
import type { Probe } from '../core/host.ts'
import { hostExec } from './host.ts'

const GONE = new Set(['ENOENT', 'ESRCH', 'EACCES', 'EPERM'])
const ifGone = (e: NodeJS.ErrnoException) => { if (GONE.has(e.code ?? '')) return undefined; throw e }

const SOCKET_TIMEOUT_MS = 3000
const CONTAINER_TIMEOUT_MS = 5000
const FOLDER_KINDS = new Set(['dev-server', 'language-server', 'claude', 'kage'])
const ENGINE_NAME: Record<Engine, string> = { docker: 'Docker', podman: 'Podman' }

async function probe<T>(name: string, run: () => Promise<T>, fallback: T, probes: Probe[]): Promise<T> {
  const start = performance.now()
  try {
    const value = await run()
    probes.push({ name, ok: true, ms: Math.round(performance.now() - start) })
    return value
  } catch (e) {
    const err = e as NodeJS.ErrnoException
    const error = err.code === 'ENOENT' ? `${name.split(' ')[0]} is not installed` : (err.message ?? String(e)).split('\n')[0]!.slice(0, 160)
    probes.push({ name, ok: false, ms: Math.round(performance.now() - start), error })
    return fallback
  }
}

function parseRows(text: string, args: Map<number, string>): (Proc & { time: string })[] {
  return text.split('\n').flatMap(l => {
    const m = l.match(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(\w{3} \w{3}\s+\d+ \d\d:\d\d:\d\d \d{4})\s+(.*)$/)
    if (!m) return []
    const started = new Date(m[5]!.replace(/^\w{3} /, ''))
    const pid = Number(m[1])
    return [{ pid, ppid: Number(m[2]), residentBytes: Number(m[3]) * 1024, time: m[4]!, startedAt: Number.isNaN(started.getTime()) ? m[5]! : started.toISOString(), label: labelOf(m[6]!, args.get(pid) ?? '') }]
  })
}

async function processes(probes: Probe[]) {
  const [rows, argv] = await Promise.all([
    probe('ps', () => hostExec('ps', ['-A', '-o', 'pid=,ppid=,rss=,time=,lstart=,comm=']), '', probes),
    probe('ps args', () => hostExec('ps', ['-A', '-o', 'pid=,args=']), '', probes),
  ])
  const args = new Map(argv.split('\n').flatMap(l => { const m = /^\s*(\d+)\s(.*)$/.exec(l); return m ? [[Number(m[1]), m[2]!] as const] : [] }))
  return parseRows(rows, args)
}

async function linuxTicks(pid: number): Promise<number | undefined> {
  return procStatTicks(await readFile(`/proc/${pid}/stat`, 'utf8').catch(ifGone) ?? '')
}

async function cpuTimes(procs: (Proc & { time: string })[], probes: Probe[]): Promise<Record<string, number>> {
  const id = (p: Proc) => `${p.pid}@${p.startedAt}`
  if (process.platform !== 'linux') return Object.fromEntries(procs.flatMap(p => { const s = cpuSeconds(p.time); return s === undefined ? [] : [[id(p), s]] }))
  const hz = Number((await probe('getconf', () => hostExec('getconf', ['CLK_TCK']), '100', probes)).trim()) || 100
  const ticks = await Promise.all(procs.map(p => linuxTicks(p.pid)))
  return Object.fromEntries(procs.flatMap((p, i) => ticks[i] === undefined ? [] : [[id(p), ticks[i]! / hz]]))
}

async function folders(procs: Proc[], probes: Probe[]): Promise<Record<number, string>> {
  const pids = procs.filter(p => FOLDER_KINDS.has(p.label.kind)).map(p => p.pid)
  if (!pids.length) return {}
  if (process.platform === 'linux') {
    const found = await Promise.all(pids.map(pid => readlink(`/proc/${pid}/cwd`).catch(ifGone)))
    return Object.fromEntries(pids.flatMap((pid, i) => found[i] ? [[pid, found[i]!]] : []))
  }
  const text = await probe('lsof cwd', () => hostExec('lsof', ['-a', '-d', 'cwd', '-p', pids.join(','), '-Fpn']), '', probes)
  const out: Record<number, string> = {}
  let pid = 0
  for (const line of text.split('\n')) if (line.startsWith('p')) pid = Number(line.slice(1)); else if (line.startsWith('n') && pid) out[pid] = line.slice(1)
  return out
}

async function readResources(probes: Probe[]): Promise<ResourceReading> {
  const procs = await processes(probes)
  const [cpu, dirs, sockets] = await Promise.all([
    probe('cpu times', () => cpuTimes(procs, probes), {}, probes),
    probe('folders', () => folders(procs, probes), {}, probes),
    probe('lsof sockets', async () => lsofSockets(await hostExec('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN,ESTABLISHED', '-FpTn'], SOCKET_TIMEOUT_MS)), [] as Socket[], probes),
  ])
  return { monoMs: performance.now(), procs: procs.map(({ time: _, ...p }) => p), cpuSeconds: cpu, folders: dirs, sockets }
}

async function engine(e: Engine, probes: Probe[]) {
  const stats = parseStats(await probe(`${e} stats`, () => hostExec(e, ['stats', '--no-stream', '--format', STATS_FORMAT], CONTAINER_TIMEOUT_MS), '', probes))
  const inspected = stats.length ? parseInspect(await probe(`${e} inspect`, () => hostExec(e, ['inspect', '--format', INSPECT_FORMAT, ...stats.map(s => s.id)], CONTAINER_TIMEOUT_MS), '', probes)) : new Map()
  return { engine: e, stats, inspected }
}

const countedIn = (e: Engine) => process.platform === 'linux' ? `the ${ENGINE_NAME[e]} engine total` : `the ${ENGINE_NAME[e]} VM's memory`

export async function containers(probes: Probe[]): Promise<ContainerRow[]> {
  return containerRows(await Promise.all((['docker', 'podman'] as const).map(e => engine(e, probes))), countedIn)
}

export function resourceSampler() {
  let last: ResourceReading | undefined
  return {
    sample: async (probes: Probe[]) => {
      const cur = await readResources(probes)
      const groups = resourceGroups(cur, last)
      last = cur
      return groups
    },
  }
}
