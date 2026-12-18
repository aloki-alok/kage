import { execFile } from 'node:child_process'
import { inspect } from 'node:util'
import { doctorBug, doctorNews, failureNews, repeatedFailures, type FailureSeen, type FailuresTold } from '../core/doctor.ts'
import { errorCode } from '../core/telemetry.ts'
import { oneLine } from '../core/text.ts'
import type { IssueReport } from '../core/issue-report.ts'

type Options = {
  run: () => Promise<string>
  store: { load(key: string): unknown; save(key: string, value: unknown): void }
  say: (text: string) => Promise<boolean>
  event: (detail: string) => void
  file?: (r: IssueReport) => Promise<void>
  canFile?: () => Promise<boolean>
  now?: () => number
}

export const runDoctor = (code: string, timeout = 120_000) => () => new Promise<string>(ok => {
  execFile(`${code}/setup.sh`, ['doctor', '--fix', '--skip=whatsapp,scopes'], { cwd: code, timeout }, (e, out) =>
    ok(`${String(out ?? '')}${e?.killed ? `\nFAIL  the doctor took over ${timeout / 1000} s, so some checks did not finish` : ''}`))
})

export function doctorWatch(o: Options) {
  return async () => {
    const told = (o.store.load('doctor-told') ?? []) as string[], out = await o.run().catch(() => '')
    for (const l of out.split('\n').filter(l => l.startsWith('fixed '))) o.event(`doctor fixed: ${l.slice(6).trim()}`)
    const n = doctorNews(out, told, (o.store.load('doctor-last') ?? []) as string[])
    o.store.save('doctor-last', n.failing)
    o.event(`doctor failing=${n.failing.length} told=${n.stable.length}`)
    if (n.dm && !await o.say(n.dm)) return
    if (!told.length || n.stable.length || !n.failing.length) o.store.save('doctor-told', n.stable)
    const now = (o.now ?? Date.now)(), filed = (o.store.load('doctor-filed') ?? {}) as Record<string, number>
    const due = n.stable.filter(f => filed[f] === undefined || now - filed[f] >= 86_400_000).flatMap(f => { const r = doctorBug(f); return r ? [[f, r] as const] : [] })
    if (!o.file || !due.length || !await (o.canFile?.() ?? Promise.resolve(true))) return
    for (const [f, r] of due) await o.file(r).then(() => { filed[f] = now }, () => o.event('doctor file failed'))
    o.store.save('doctor-filed', filed)
  }
}

export function failureWatch(o: Pick<Options, 'store' | 'say'> & { events: () => { kind: string; detail: string }[]; day: () => string; atLeast: () => number; seen?: () => Record<string, FailureSeen> }) {
  return async () => {
    const before = (o.store.load('failures-told') ?? { day: '', told: [] }) as FailuresTold
    const n = failureNews(repeatedFailures(o.events(), o.atLeast()), before, o.day(), o.seen?.())
    if (n.dm && !await o.say(n.dm)) return
    o.store.save('failures-told', n.told)
  }
}

const utcDay = (t: number) => new Date(t).toISOString().slice(0, 10)
const argText = (a: unknown) => typeof a === 'string' ? a : a instanceof Error ? a.message : inspect(a, { breakLength: Infinity })

export function failureSeen() {
  let day = '', byCode: Record<string, FailureSeen> = {}
  return {
    see(args: unknown[], now: number) {
      const code = errorCode(args[0])
      if (!code) return
      if (utcDay(now) !== day) { day = utcDay(now); byCode = {} }
      const was = byCode[code]?.at ?? [], at = new Date(now).toTimeString().slice(0, 5)
      byCode[code] = { at: (was.at(-1) === at ? was : [...was, at]).slice(-3), last: oneLine(args.slice(1).map(argText).join(' ')).slice(0, 2000) }
    },
    on: (d: string) => d === day ? byCode : {},
  }
}
