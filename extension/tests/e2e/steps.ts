import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Snapshot } from '../../../src/core/browser-act.ts'
import type { Page } from '../../../src/core/browser.ts'
import type { Task } from '../../../src/core/task.ts'
import { sessionTools } from '../../../src/runtime/kage-tools.ts'
import { openLedgers } from '../../../src/runtime/ledger.ts'

type Call = (op: string, args: unknown) => Promise<unknown>
type Kit = { call: Call; check: (what: string, ok: boolean, got?: string) => void; base: string }

export function ownerSession(call: Call) {
  const dir = mkdtempSync(join(tmpdir(), 'kage-e2e-steps-')), origin = { channel: 'C1', ts: '1.1' }
  const task = { type: 'task', content: 'Task from Sam: fill the form', fromOwner: true, meta: { channel: 'C1', thread_ts: '1.1', place: '#ops' }, origin } as Task
  const session = sessionTools({
    title: 'Kage', owner: () => 'UOWNER001', bot: {} as never, user: {} as never, botDm: () => 'DBOT', dir, ledgers: openLedgers(dir), send: () => true,
    memory: { own: '/own', owner: '/owner' }, handedOnly: () => false, turn: () => [task], browser: { block: [], call }, sendJudge: async () => 'VERDICT: NOT_ASKED',
  })
  session.onTask(task)
  return (name: string, args: Record<string, unknown>) => session.tools.find(t => t.name === name)!.run({ channel: 'C1', thread_ts: '1.1', ...args })
}

export async function checkSteps({ call, check, base }: Kit) {
  const run = ownerSession(call)
  const open = async () => {
    const { tabId: tab } = await call('open', { url: `${base}form.html` }) as { tabId: number }
    await new Promise(r => setTimeout(r, 1000))
    const page = await call('snapshot', { tabId: tab }) as Snapshot
    await run('browser_snapshot', { tab })
    return { tab, page, at: (name: string) => page.elements.find(e => e.name === name)!.ref }
  }
  const out = async (tab: number) => (await call('read', { tabId: tab }) as Page).text.split('\n')[0]!.trim()
  const fill = (at: (name: string) => number) => [
    { do: 'type', target: at('Name'), text: 'Asha' }, { do: 'type', target: at('City'), text: 'Pune' }, { do: 'type', target: at('Note'), text: 'Call first' }, { do: 'type', target: at('Team'), text: 'Support' },
    { do: 'click', target: at('Weekly') }, { do: 'click', target: at('Save') },
  ]
  const timed = async (work: () => Promise<unknown>) => { const start = Date.now(); await work(); return Date.now() - start }

  const one = await open(), all = await open()
  const oneByOne = await timed(async () => { for (const { do: act, ...step } of fill(one.at)) await run(`browser_${act}`, { tab: one.tab, ...step }) })
  let answer = ''
  const inOneCall = await timed(async () => { answer = (await run('browser_steps', { tab: all.tab, steps: fill(all.at) })).text })
  check('one call fills five fields (name, city, note, team, weekly) and saves the form', answer.startsWith('done: all 6 steps.') && (await out(all.tab)) === 'Asha, Pune, Call first, Support, true', `${answer} | ${await out(all.tab)}`)
  check('the same steps one by one end the same', (await out(one.tab)) === 'Asha, Pune, Call first, Support, true', await out(one.tab))
  check(`one call is faster than six (${inOneCall} ms, ${oneByOne} ms)`, inOneCall < oneByOne)

  const next = await open()
  const crossed = await run('browser_steps', { tab: next.tab, steps: [{ do: 'click', target: next.at('Next page') }, { do: 'type', target: next.at('Name'), text: 'lost' }] })
  const after = await call('snapshot', { tabId: next.tab }) as Snapshot
  check('a new page with the same numbers and names stops the steps', crossed.isError === true && /another page/.test(crossed.text) && after.elements.find(e => e.ref === next.at('Name'))?.value === '', crossed.text)
  const stale = await call('click', { tabId: next.tab, ref: next.at('Save'), expect: { host: '127.0.0.1', doc: next.page.doc, role: 'button', name: 'Save' } }).then(() => 'clicked', (e: Error) => e.message)
  check('the page itself refuses a click meant for the page before it', /another page/.test(stale), stale)

  const renamed = await open()
  const stopped = await run('browser_steps', { tab: renamed.tab, steps: [{ do: 'click', target: renamed.at('Rename') }, { do: 'click', target: renamed.at('Draft') }] })
  check('a button that changed its name during the steps is not clicked', stopped.isError === true && /now reads "Publish"/.test(stopped.text) && (await out(renamed.tab)) === 'ready', stopped.text)
}
