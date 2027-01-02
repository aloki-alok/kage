import { fromThePageItself, parseAct, type Act } from '../../core/browser-act.ts'
import type { KnownPage } from '../../core/browser-change.ts'
import type { Result } from '../kage-tools.ts'
import { pageAfter, settled, tabKeyOf, takeStep, type Done, type Kit } from './browser-step.ts'

type Step = Exclude<Act, { url: string }>

const wrong = (text: string): Result => ({ isError: true, text })
const nameOf = (act: Step) => act.action === 'press' ? `press ${act.key}` : `${act.action} [${act.ref}]`

function parseStep(raw: unknown): Step | { error: string } {
  const { do: action, target, text, key } = (raw ?? {}) as Record<string, unknown>
  if (action !== 'click' && action !== 'type' && action !== 'press') return { error: 'do must be click, type or press' }
  return parseAct({ action, ref: target, text, key }) as Step | { error: string }
}

function plan(raw: unknown, known: KnownPage): { steps: Step[] } | { error: string } {
  if (!Array.isArray(raw) || !raw.length) return { error: 'browser_steps needs steps' }
  const on = new Set(known.elements.map(e => e.ref)), steps: Step[] = []
  for (const [i, one] of raw.entries()) {
    const step = parseStep(one)
    if ('error' in step) return { error: `nothing was done. step ${i + 1}: ${step.error}` }
    if ('ref' in step && !on.has(step.ref)) return { error: `nothing was done. step ${i + 1}: [${step.ref}] was not on the page when you last saw it: take a new snapshot` }
    steps.push(step)
  }
  return { steps }
}

export async function runSteps(kit: Kit, args: Record<string, unknown>): Promise<Result> {
  if (typeof args.tab !== 'number') return wrong('browser_steps needs tab, from browser_tabs')
  const known = kit.pages.get(tabKeyOf(args, args.tab))
  if (!known) return wrong('nothing was done: you have not seen that tab yet, so take a browser_snapshot first')
  if (known.elements.some(fromThePageItself)) return wrong('nothing was done: a dialog is open on the page. Answer it with browser_press_key first')
  if (known.doc === undefined) return wrong('nothing was done: reload the Kage extension in Chrome, because this version cannot run several steps. Until then, use one call for each step')
  const planned = plan(args.steps, known)
  return 'error' in planned ? wrong(planned.error) : runPlan(kit, args, planned.steps, { ...known, doc: known.doc })
}

async function runPlan(kit: Kit, args: Record<string, unknown>, steps: Step[], { doc, address, elements }: KnownPage & { doc: number }): Promise<Result> {
  let last: Done = { tab: args.tab, loads: false }
  const controls = new Map(elements.map(e => [e.ref, e]))
  const stopped = async (i: number, why: string) => wrong(`stopped at step ${i + 1} of ${steps.length} (${nameOf(steps[i]!)}), with ${i} done: ${why}\n${await pageAfter(kit, args, last)}`)
  for (const [i, step] of steps.entries()) {
    const control = 'ref' in step ? controls.get(step.ref) : undefined, previous = steps[i - 1]
    const isLast = i === steps.length - 1, waits = isLast || step.action !== 'type' || !!control?.dropdown
    const done = await takeStep(kit, step, args, { doc, address, control, focus: previous?.action === 'type' ? previous.ref : undefined, waits })
    if ('isError' in done) return stopped(i, done.text)
    last = done
    if (isLast) break
    if (done.opened) return stopped(i + 1, `the step before it opened tab ${done.opened}, shown here`)
    if (waits) await settled(kit, done)
  }
  return { text: `done: all ${steps.length} steps.${last.opened ? ` The last one opened tab ${last.opened}.` : ''} ${await pageAfter(kit, args, last)}` }
}
