import { meets, readValue, scoreboard, type Objective, type Reading } from '../../core/objective.ts'
import { pinsChanged, type Probe } from '../../core/tripwire.ts'
import { buildProbe, tripwireCfg, type TripwireSettings } from '../probe-jobs.ts'
import { pin, runProbe } from '../probes.ts'
import type { Store } from '../store.ts'

const STALE_RUNS = 3
type Measured = { name: string; by: 'owner' | 'kage'; paused: boolean; objective?: Objective }

export function kageletMeasures(o: {
  kind?: 'kagelet' | 'job'
  store: Pick<Store, 'load' | 'save'>
  settings: () => { measureMinutes: number; trendRuns: number }
  tripwires: () => TripwireSettings
  event: (who: string, detail: string) => void
}) {
  const READINGS = `${o.kind ?? 'kagelet'}-readings`, APPROVED = `${o.kind ?? 'kagelet'}-measures`
  const readings = () => (o.store.load(READINGS) ?? {}) as Record<string, { measure: string; list: Reading[]; moved?: { value: number; at: number } }>
  const trend = (name: string, measure?: string) => { const r = readings()[name]; return r && (measure === undefined || r.measure === measure) ? r.list : [] }
  const approved = () => (o.store.load(APPROVED) ?? {}) as Record<string, Probe>
  const running = new Set<string>()
  const forgotten = new Map<string, number>()
  function approve(name: string, command: string): string | undefined {
    const p = buildProbe({ command }, tripwireCfg(o.tripwires()).patternMax)
    if (typeof p === 'string') return p
    o.store.save(APPROVED, { ...approved(), [name]: p })
  }
  async function measure(k: Measured & { objective: Objective }, now: number): Promise<Reading> {
    if (k.by === 'owner' && approved()[k.name]?.command !== k.objective.measure) { const why = approve(k.name, k.objective.measure); if (why) return { at: now, failed: why } }
    const p = approved()[k.name]
    if (p?.command !== k.objective.measure) return { at: now, failed: 'the owner has not approved this measure' }
    const c = tripwireCfg(o.tripwires())
    const run = await runProbe(p, { timeoutMs: c.timeoutSec * 1000, maxBytes: c.maxKb * 1024, patternMax: c.patternMax, lineMax: c.lineMax, env: c.env })
    const value = run.ok ? readValue(run.out) : undefined
    return value === undefined ? { at: now, failed: run.refused ?? run.why ?? 'it printed no single "value: <n>" line' } : { at: now, value }
  }
  return {
    approve,
    approvals: () => Object.entries(approved()).map(([name, p]) => ({ name, command: p.command })),
    approved: (name: string) => { const p = approved()[name]; return p && !pinsChanged(p.pins, pin(p.command)).length ? p.command : undefined },
    readings: (name: string) => trend(name),
    lastMoved(name: string, measure: string, now: number) {
      const r = readings()[name], last = r?.list.at(-1)
      if (r?.measure !== measure || !last || last.value === undefined || !(now - last.at <= STALE_RUNS * o.settings().measureMinutes * 60_000)) return undefined
      return r.moved
    },
    known: () => [...new Set([...Object.keys(readings()), ...Object.keys(approved())])],
    board: (name: string, objective: Objective | undefined) => objective && scoreboard(objective, trend(name, objective.measure)),
    forget(name: string) {
      const { [name]: _r, ...r } = readings(), { [name]: _a, ...a } = approved()
      o.store.save(READINGS, r); o.store.save(APPROVED, a)
      forgotten.set(name, (forgotten.get(name) ?? 0) + 1)
    },
    async tick(kagelets: Measured[], now: number) {
      const s = o.settings()
      for (const k of kagelets) {
        if (k.paused || !k.objective || running.has(k.name) || now - (trend(k.name, k.objective.measure).at(-1)?.at ?? -Infinity) < s.measureMinutes * 60_000) continue
        running.add(k.name)
        const era = forgotten.get(k.name)
        const r = await measure({ ...k, objective: k.objective }, now).finally(() => running.delete(k.name))
        if (forgotten.get(k.name) !== era) continue
        const was = readings()[k.name], kept = was?.measure === k.objective.measure ? was.moved : undefined
        const moved = r.value === undefined || r.value === kept?.value ? kept : { value: r.value, at: now }
        o.store.save(READINGS, { ...readings(), [k.name]: { measure: k.objective.measure, list: [...trend(k.name, k.objective.measure), r].slice(-s.trendRuns), ...moved && { moved } } })
        o.event(k.name, r.value === undefined ? 'measure failed' : meets(r.value, k.objective.target) ? 'measure met' : 'measure working')
      }
    },
  }
}
