import { existsSync, readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { floorOf, folderCovers, maskForJev, stepOf, stepReach, type Step } from '../core/step.ts'
import { executedFiles } from '../core/shell-words.ts'
import { decide, type TrustLine } from '../core/trust.ts'
import type { Ledgers } from './ledger.ts'
import { log, logKey } from './log.ts'

export type StepMode = 'off' | 'shadow' | 'on'
type Running = { command: string; who: string | undefined; verdict?: Promise<Verdict>; cleared?: true }
type Verdict = { run: boolean; by: 'floor' | 'standing yes' | 'jev' | 'jev unsure' | 'jev failed' | 'no jev' | 'owner no'; why: string; reach: string; line?: string }
export type JevStep = (masked: string) => Promise<{ run: boolean; routine: number; owner: number } | { error: string }>

type StepGateOptions = {
  mode: () => StepMode
  covered: (who: string, step: Step, reach: string) => string | false | undefined
  jev?: JevStep
  read: (path: string, dir: string | undefined) => string | undefined
  record: (key: string, who: string, v: Verdict, detail: string) => void
}

const NO_RELAY = 'no relay for this session'
const backgrounds = (command: string) => executedFiles(command).some(e => 'ran' in e && e.background)

export function stepGate(o: StepGateOptions) {
  const running = new Map<string, Map<string, Running>>()
  const backgrounded = new Set<string>()

  async function judge(r: Running & { who: string }): Promise<Verdict> {
    const step = stepOf(r.command, o.read), reach = stepReach(step)
    const floor = floorOf(step)
    if (floor) return { run: false, by: 'floor', why: floor, reach }
    const line = o.covered(r.who, step, reach)
    if (line === false) return { run: false, by: 'owner no', why: 'the owner said no to this step', reach }
    if (line) return { run: true, by: 'standing yes', why: `the owner said yes always to this exact step (line ${line})`, reach, line }
    if (!o.jev) return { run: false, by: 'no jev', why: 'no Jev key is set, so only a standing yes clears a step', reach }
    const t0 = Date.now(), a = await o.jev(maskForJev(r.command))
    if ('error' in a) return { run: false, by: 'jev failed', why: `Jev did not answer (${a.error})`, reach }
    const detail = `routine ${a.routine.toFixed(2)}, owner-needed ${a.owner.toFixed(2)}, ${Date.now() - t0} ms`
    return { run: a.run, by: a.run ? 'jev' : 'jev unsure', why: detail, reach }
  }

  function refusal(v: Verdict): string {
    if (v.by === 'floor') return `${NO_RELAY}: this step is ${v.why}, which only the owner approves. Ask the owner with kind prod-shell and reach "${v.reach}". Their yes runs it in their own turn.`
    return `${NO_RELAY}: ${v.why}. Ask the owner with kind step and reach "${v.reach}". A yes runs it in their own turn, and a yes always lets this teammate run this exact step again with no ask.`
  }

  return {
    started(key: string, id: string, command: string, who: string | undefined, background = false) {
      if (background || backgrounds(command)) backgrounded.add(key)
      const steps = running.get(key) ?? new Map<string, Running>()
      steps.set(id, { command, who })
      running.set(key, steps)
    },
    passOf(key: string): string | undefined {
      const steps = [...running.get(key)?.entries() ?? []]
      return steps.length === 1 && steps[0]![1].cleared ? steps[0]![0] : undefined
    },
    ended(key: string, id?: string) {
      if (id === undefined) running.delete(key)
      else running.get(key)?.delete(id)
    },
    async allow(key: string): Promise<{ ok: true } | { ok: false; why: string }> {
      const mode = o.mode()
      const steps = [...running.get(key)?.values() ?? []]
      if (mode === 'off' || steps.length !== 1) return { ok: false, why: mode === 'off' || !steps.length ? NO_RELAY : `${NO_RELAY}: several shell steps run at once, so none is cleared` }
      if (backgrounded.has(key)) return { ok: false, why: `${NO_RELAY}: a step in this thread was started in the background and may still be running, so no step here is cleared without the owner` }
      const r = steps[0]!
      if (!r.who) return { ok: false, why: `${NO_RELAY}: only a listed teammate's own turn can have a step cleared` }
      const first = !r.verdict
      r.verdict ??= judge({ ...r, who: r.who })
      const v = await r.verdict
      if (first) o.record(key, r.who, v, mode)
      if (v.run && mode === 'on') r.cleared = true
      return r.cleared ? { ok: true } : { ok: false, why: mode === 'shadow' ? `${NO_RELAY} (trust.steps is shadow, which would have ${v.run ? 'run' : 'asked'}: ${v.by})` : refusal(v) }
    },
  }
}

const MAX_SCRIPT = 64_000

const scriptReader = (home: string) => (path: string, dir: string | undefined): string | undefined => {
  const at = (p: string) => p.replace(/^~(?=\/|$)/, home)
  const file = resolve(at(dir ?? home), at(path))
  return existsSync(file) && statSync(file).isFile() && statSync(file).size <= MAX_SCRIPT ? readFileSync(file, 'utf8') : undefined
}

export function hubSteps(o: { mode: () => StepMode; lines: () => TrustLine[]; home: string; ledgers: Ledgers; jev?: JevStep }) {
  const at = (p: string) => p.replace(/^~(?=\/|$)/, o.home)
  return stepGate({
    mode: o.mode, read: scriptReader(o.home), ...o.jev && { jev: o.jev },
    covered: (who, step, reach) => {
      const exact = decide(o.lines(), { who, kind: 'step', reach })
      if (exact.do !== 'ask') return exact.do === 'go' && exact.line.id
      const folders = o.lines().filter(l => l.state === 'live' && l.who === who && l.kind === 'step' && l.reach.includes('*') && folderCovers(step, at(l.reach), (p, dir) => resolve(at(dir ?? '~'), at(p))))
      return folders.some(l => l.answer === 'no') ? false : folders.find(l => !l.once)?.id
    },
    record: (key, who, v, mode) => {
      log(`step ${logKey(key)}: ${mode} ${v.run ? 'run' : 'ask'} by ${v.by}, ${v.why}`)
      o.ledgers.event({ kind: 'step', who, trace: key, detail: `${mode} ${v.run ? 'run' : 'ask'} ${v.by}` })
      if (v.run && mode === 'on') o.ledgers.add('trust-steps', [key, who, 'step', v.reach, v.line ?? 'jev'])
    },
  })
}
