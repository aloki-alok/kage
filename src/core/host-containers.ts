export type Engine = 'docker' | 'podman'
export type ContainerRow = {
  engine: Engine
  id: string
  name: string
  cpuPercentOfOneCpu?: number
  memoryBytes?: number
  restarts?: number
  startedAt?: string
  ports: number[]
  alsoListedBy?: Engine
  countedIn: string
}

const ID_LENGTH = 12
const SIZE: Record<string, number> = { B: 1, KB: 1e3, MB: 1e6, GB: 1e9, TB: 1e12, KIB: 1024, MIB: 1024 ** 2, GIB: 1024 ** 3, TIB: 1024 ** 4 }
const NAME_LIMIT = 60

export function sizeBytes(text: string): number | undefined {
  const m = /^([\d.]+)\s*([KMGT]?i?B)$/i.exec(text.trim())
  const unit = m && SIZE[m[2]!.toUpperCase()]
  return unit ? Number(m[1]) * unit : undefined
}

export const STATS_FORMAT = '{{.ID}}\t{{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}'
export const INSPECT_FORMAT = '{{.Id}}\t{{.RestartCount}}\t{{.State.StartedAt}}\t{{json .NetworkSettings.Ports}}'

type Stat = { id: string; name: string; cpu?: number; memory?: number }
type Inspected = { restarts?: number; startedAt?: string; ports: number[] }

export function parseStats(text: string): Stat[] {
  return text.split('\n').flatMap(line => {
    const [id, name, cpu, mem] = line.split('\t')
    if (!id || !name || !/^[0-9a-f]+$/.test(id)) return []
    const pct = Number(cpu?.replace('%', ''))
    return [{ id: id.slice(0, ID_LENGTH), name: name.replace(/^\//, '').slice(0, NAME_LIMIT), ...Number.isFinite(pct) && cpu && { cpu: pct }, ...sizeBytes(mem?.split('/')[0] ?? '') !== undefined && { memory: sizeBytes(mem!.split('/')[0]!) } }]
  })
}

function hostPorts(json: string): number[] {
  try {
    const ports = JSON.parse(json) as Record<string, { HostPort?: string }[] | null> | null
    return [...new Set(Object.values(ports ?? {}).flatMap(b => (b ?? []).map(x => Number(x.HostPort)).filter(n => n > 0)))].sort((a, b) => a - b)
  } catch { return [] }
}

export function parseInspect(text: string): Map<string, Inspected> {
  const out = new Map<string, Inspected>()
  for (const line of text.split('\n')) {
    const [id, restarts, started, ports] = line.split('\t')
    if (!id || !/^[0-9a-f]+$/.test(id)) continue
    out.set(id.slice(0, ID_LENGTH), { ...restarts && { restarts: Number(restarts) }, ...started && !started.startsWith('0001') && { startedAt: started }, ports: hostPorts(ports ?? 'null') })
  }
  return out
}

export function containerRows(found: { engine: Engine; stats: Stat[]; inspected: Map<string, Inspected> }[], engineGroup: (e: Engine) => string): ContainerRow[] {
  const rows = new Map<string, ContainerRow>()
  for (const { engine, stats, inspected } of found) for (const s of stats) {
    const seen = rows.get(s.id)
    if (seen) { seen.alsoListedBy ??= engine; continue }
    const i = inspected.get(s.id)
    rows.set(s.id, {
      engine, id: s.id, name: s.name,
      ...s.cpu !== undefined && { cpuPercentOfOneCpu: s.cpu }, ...s.memory !== undefined && { memoryBytes: s.memory },
      ...i?.restarts !== undefined && { restarts: i.restarts }, ...i?.startedAt && { startedAt: i.startedAt },
      ports: i?.ports ?? [], countedIn: engineGroup(engine),
    })
  }
  return [...rows.values()].sort((a, b) => (b.memoryBytes ?? 0) - (a.memoryBytes ?? 0))
}
