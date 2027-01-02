import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Task } from '../../core/task.ts'
import type { Element } from '../../core/browser-act.ts'
import { openLedgers } from '../ledger.ts'
import { sessionTools } from '../kage-tools.ts'
import { instantClock } from './instant-clock.ts'

type Page = { url: string; doc?: number; elements: Element[]; focus?: number }
type Setup = { said?: string[][]; noQuiet?: true; yes?: boolean; looks?: false; onCard?: (page: Page) => void; words?: string; doc?: number | 'none'; onStep?: (page: Page, op: string, ref: number) => { tabId?: number } | void }

const form = (): Element[] => [
  { ref: 1, role: 'textbox', name: 'Name', value: '' },
  { ref: 2, role: 'textbox', name: 'City', value: '' },
  { ref: 3, role: 'checkbox', name: 'Weekly', value: 'not checked' },
  { ref: 4, role: 'button', name: 'Save' },
  { ref: 5, role: 'button', name: 'Delete project' },
  { ref: 6, role: 'link', name: 'Next page' },
]

function setup(o: Setup = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'kage-browser-steps-')), turn: Task[] = [], did: string[] = [], waited: number[] = [], cards: string[] = [], expected: { submits?: string }[] = []
  const page: Page = { url: 'https://forms.example.com/new', doc: o.doc === 'none' ? undefined : o.doc ?? 1, elements: form() }
  const at = (ref: unknown) => page.elements.find(e => e.ref === ref)
  const looks = { n: 0 }
  const browser = {
    block: ['bank.example.com'], clock: instantClock(),
    call: async (op: string, args: Record<string, unknown>) => {
      if (op === 'describe') return structuredClone({ url: page.url, doc: page.doc, el: at(args.ref), focused: at(page.focus) })
      if (op === 'snapshot') looks.n++
      if (op === 'snapshot') return structuredClone({ title: 'Form', url: page.url, doc: page.doc, elements: page.elements })
      if (op === 'quiet') { waited.push(Number(args.patience)); if (o.noQuiet) throw new Error('unknown op quiet'); return { said: o.said?.[waited.length - 1] } }
      if (op === 'crop' || op === 'screenshot') throw new Error('no picture')
      const ref = Number(args.ref ?? page.focus), el = at(ref)
      expected.push(args.expect as { submits?: string })
      did.push(`${op} ${op === 'type' ? `${ref} ${args.text}` : op === 'press' ? args.key : ref}`)
      if (op === 'type') { el!.value = String(args.text); page.focus = ref }
      if (op === 'click' && el!.role === 'checkbox') el!.value = 'checked'
      return o.onStep?.(page, op, ref) ?? {}
    },
  }
  const t = sessionTools({
    title: 'Kage', owner: () => 'UOWNER001', bot: {} as never, user: {} as never, botDm: () => 'DBOT', dir, ledgers: openLedgers(dir), send: () => true, memory: { own: '/own', owner: '/owner' }, handedOnly: () => false, turn: () => turn, browser,
    approve: async (_tool: string, line: string) => { cards.push(line); o.onCard?.(page); return o.yes === true }, sendJudge: async () => 'VERDICT: NOT_ASKED',
  })
  const task = { type: 'task', content: `Task from Sam: ${o.words ?? 'fill the form'}`, fromOwner: true, meta: { channel: 'C1', thread_ts: '5.5', place: '#ops' }, origin: { channel: 'C1', ts: '5.5' } } as Task
  turn.push(task)
  t.onTask(task)
  const run = (name: string, args: Record<string, unknown> = {}) => t.tools.find(x => x.name === name)!.run({ channel: 'C1', thread_ts: '5.5', tab: 3, ...args })
  const steps = async (...list: unknown[]) => {
    if (o.looks !== false) await run('browser_snapshot')
    return run('browser_steps', { steps: list })
  }
  return { did, expected, cards, page, waited, looks, run, steps }
}

const NAME = { do: 'type', target: 1, text: 'Asha' }, CITY = { do: 'type', target: 2, text: 'Pune' }, WEEKLY = { do: 'click', target: 3 }, SAVE = { do: 'click', target: 4 }

describe('several browser steps in one call', () => {
  test('run in order and answer once, with everything that changed', async () => {
    const s = setup()
    const r = await s.steps(NAME, CITY, WEEKLY, SAVE)
    assert.equal(r.isError, undefined, r.text)
    assert.deepEqual(s.did, ['type 1 Asha', 'type 2 Pune', 'click 3', 'click 4'])
    assert.match(r.text, /^done: all 4 steps\./)
    for (const line of ['[1] textbox "Name" = "Asha"', '[2] textbox "City" = "Pune"', '[3] checkbox "Weekly" = "checked"']) assert.ok(r.text.includes(line), r.text)
  })

  test('it waits for the page after a click, and not between two typed fields', async () => {
    const typed = setup(), clicked = setup()
    await typed.steps(NAME, CITY)
    await clicked.steps(WEEKLY, NAME)
    assert.deepEqual([typed.waited.length, clicked.waited.length], [1, 2])
  })

  test('a step that cannot be undone still waits on its card, and a no stops the rest', async () => {
    const s = setup({ yes: false })
    const r = await s.steps(NAME, { do: 'click', target: 5 }, SAVE)
    assert.equal(r.isError, true)
    assert.equal(s.cards.length, 1)
    assert.match(s.cards[0]!, /click button "Delete project", after it typed Name = "Asha"/)
    assert.deepEqual(s.did, ['type 1 Asha'])
    assert.match(r.text, /^stopped at step 2 of 3 .*the owner said no/)
    assert.match(r.text, /\[1\] textbox "Name" = "Asha"/)
  })

  test('the owner saying yes to that card lets the rest go on', async () => {
    const s = setup({ yes: true })
    assert.equal((await s.steps(NAME, { do: 'click', target: 5 }, CITY)).isError, undefined)
    assert.deepEqual(s.did, ['type 1 Asha', 'click 5', 'type 2 Pune'])
  })

  test('a send the task did not ask for waits on its card', async () => {
    const s = setup({ yes: false })
    s.page.elements[3] = { ref: 4, role: 'button', name: 'Send' }
    await s.steps(NAME, SAVE)
    assert.equal(s.cards.length, 1)
    assert.deepEqual(s.did, ['type 1 Asha'])
  })

  test('a new page stops the rest, even when its controls carry the same numbers and names', async () => {
    const s = setup({ onStep: (page, op) => { if (op === 'click') page.doc = 2 } })
    const r = await s.steps(NAME, { do: 'click', target: 6 }, CITY)
    assert.deepEqual(s.did, ['type 1 Asha', 'click 6'])
    assert.match(r.text, /^stopped at step 3 of 3 .*another page/)
  })

  test('the last step may open a new page', async () => {
    const s = setup({ onStep: (page, op) => { if (op === 'click') page.doc = 2 } })
    assert.equal((await s.steps(NAME, { do: 'click', target: 6 })).isError, undefined)
  })

  test('a control that changed its name during the steps is not touched', async () => {
    const s = setup({ onStep: (page, op) => { if (op === 'click') page.elements[3]!.name = 'Publish' } })
    const r = await s.steps(WEEKLY, SAVE)
    assert.deepEqual(s.did, ['click 3'])
    assert.match(r.text, /now reads "Publish"/)
  })

  test('a step that opened another tab stops the rest and shows that tab', async () => {
    const s = setup({ onStep: (_page, op) => op === 'click' ? { tabId: 12 } : undefined })
    const r = await s.steps({ do: 'click', target: 6 }, NAME)
    assert.deepEqual(s.did, ['click 6'])
    assert.match(r.text, /tab 12/)
  })

  test('nothing runs when one of the steps is wrong', async () => {
    for (const wrong of [{ do: 'click' }, { do: 'type', target: 1 }, { do: 'press', key: 'F5' }, { do: 'navigate', url: 'https://a.example' }, { do: 'click', target: 99 }]) {
      const s = setup(), r = await s.steps(NAME, wrong)
      assert.equal(r.isError, true, JSON.stringify(wrong))
      assert.match(r.text, /step 2/)
      assert.deepEqual(s.did, [])
    }
    assert.equal((await setup().steps()).isError, true)
  })

  test('a page on a blocked site is refused before any step', async () => {
    const s = setup({ looks: false })
    await s.run('browser_snapshot')
    s.page.url = 'https://bank.example.com/pay'
    assert.match((await s.steps(NAME)).text, /refused: that is a site the owner blocked/)
    assert.deepEqual(s.did, [])
  })

  test('nothing runs when the page was replaced after the last look, even with the same numbers and names', async () => {
    const s = setup({ looks: false })
    await s.run('browser_snapshot')
    s.page.doc = 2
    const r = await s.steps(NAME)
    assert.deepEqual(s.did, [])
    assert.match(r.text, /another page/)
  })

  test('nothing runs on a page this session never looked at', async () => {
    const s = setup({ looks: false }), r = await s.steps(NAME)
    assert.deepEqual(s.did, [])
    assert.match(r.text, /browser_snapshot/)
  })

  test('the answer to a step counts as a look', async () => {
    const s = setup({ looks: false, onStep: (page, op) => { if (op === 'click') page.elements.push({ ref: 7, role: 'textbox', name: 'Team', value: '' }) } })
    await s.run('browser_snapshot')
    await s.run('browser_click', { target: 3 })
    assert.equal((await s.steps(NAME, { do: 'type', target: 7, text: 'Support' })).isError, undefined)
  })

  test('one click with a number from another page, or from no look at all, does nothing', async () => {
    const s = setup({ looks: false })
    assert.match((await s.run('browser_click', { target: 4 })).text, /take a snapshot first/)
    await s.run('browser_snapshot')
    s.page.doc = 2
    assert.match((await s.run('browser_click', { target: 4 })).text, /another page/)
    assert.deepEqual(s.did, [])
  })

  test('what the page said after an earlier step is in the last answer', async () => {
    const s = setup({ said: [['That member was not added'], ['Saved']] })
    assert.match((await s.steps(WEEKLY, SAVE)).text, /> That member was not added\n> Saved/)
  })

  test('Enter in a form that deletes something asks the owner, and the extension checks the same button', async () => {
    const s = setup({ yes: true })
    s.page.elements[1]!.submits = 'Delete project'
    await s.steps(CITY, { do: 'press', key: 'Enter' })
    assert.match(s.cards[0]!, /press Enter in textbox "City"/)
    assert.equal(s.expected.at(-1)?.submits, 'Delete project')
  })

  test('an app that moves to another address without loading a page stops the rest', async () => {
    const s = setup({ onStep: (page, op) => { if (op === 'click') page.url = 'https://forms.example.com/other' } })
    const r = await s.steps({ do: 'click', target: 6 }, SAVE)
    assert.deepEqual(s.did, ['click 6'])
    assert.match(r.text, /another address/)
  })

  test('a link that now opens another site is not followed', async () => {
    const s = setup({ onStep: (page, op, ref) => { if (op === 'click' && ref === 3) page.elements[5]!.to = 'evil.example' } })
    s.page.elements[5]!.to = 'forms.example.com'
    const r = await s.steps(WEEKLY, { do: 'click', target: 6 })
    assert.deepEqual(s.did, ['click 3'])
    assert.match(r.text, /now opens evil\.example/)
  })

  test('a key after typing goes only to the field that was typed in', async () => {
    const s = setup({ onStep: (page, op) => { if (op === 'type') page.focus = 4 } })
    const r = await s.steps(NAME, { do: 'press', key: 'Enter' })
    assert.deepEqual(s.did, ['type 1 Asha'])
    assert.match(r.text, /focus/)
    const calm = setup()
    await calm.steps(NAME, { do: 'press', key: 'Enter' })
    assert.deepEqual(calm.did, ['type 1 Asha', 'press Enter'])
  })

  test('a key press lands only on a control the session saw', async () => {
    const s = setup({ looks: false })
    await s.run('browser_snapshot')
    s.page.elements.push({ ref: 7, role: 'link', name: 'Join now' })
    s.page.focus = 7
    const r = await s.steps({ do: 'press', key: 'Enter' })
    assert.deepEqual(s.did, [])
    assert.match(r.text, /focus is on a control you have not seen/)
    const known = setup({ looks: false })
    known.page.focus = 6
    await known.run('browser_snapshot')
    await known.steps({ do: 'press', key: 'Enter' })
    assert.deepEqual(known.did, ['press Enter'])
  })

  test('an app that keeps its place after the # stops the steps when that place changes', async () => {
    const s = setup({ looks: false })
    s.page.url = 'https://forms.example.com/new#/record/1'
    await s.run('browser_snapshot')
    s.page.url = 'https://forms.example.com/new#/record/2'
    const r = await s.steps(SAVE)
    assert.deepEqual(s.did, [])
    assert.match(r.text, /another address/)
  })

  test('a control the last answer left out cannot be used until a snapshot shows it', async () => {
    const s = setup({ looks: false, onStep: (page, op, ref) => { if (op === 'click' && ref === 6) { page.url = 'https://forms.example.com/list'; page.elements = Array.from({ length: 200 }, (_, i) => ({ ref: i + 1, role: 'button', name: `Open the row with number ${i + 1}` })) } } })
    await s.run('browser_snapshot')
    assert.match((await s.run('browser_click', { target: 6 })).text, /more lines not shown/)
    const r = await s.steps({ do: 'click', target: 199 })
    assert.match(r.text, /\[199\] was not shown to you/)
    await s.steps({ do: 'click', target: 2 })
    await s.run('browser_snapshot')
    await s.steps({ do: 'click', target: 199 })
    assert.deepEqual(s.did, ['click 6', 'click 2', 'click 199'])
  })

  test('a button gets more time than a checkbox before the next step, because it may open another page', async () => {
    const box = setup(), button = setup(), picked = setup()
    picked.page.elements[1] = { ref: 2, role: 'combobox', name: 'City', dropdown: true }
    await box.steps(WEEKLY, NAME)
    await button.steps(SAVE, NAME)
    await picked.steps(CITY, NAME)
    assert.ok(button.waited[0]! > box.waited[0]!, `${button.waited} ${box.waited}`)
    assert.ok(picked.waited[0]! > box.waited[0]!, `${picked.waited} ${box.waited}`)
  })

  test('an extension that cannot tell when a page is quiet still gets a wait between steps', async () => {
    const s = setup({ noQuiet: true, looks: false })
    await s.run('browser_snapshot')
    const before = s.looks.n
    assert.equal((await s.steps(SAVE)).isError, undefined)
    const one = s.looks.n - before
    await s.steps(SAVE, NAME)
    assert.equal(s.looks.n - before - one, 2 * one)
  })

  test('a page that loads again while the card waits is not acted on', async () => {
    const s = setup({ yes: true, onCard: page => { page.doc = 2 } })
    const r = await s.steps({ do: 'click', target: 5 }, NAME)
    assert.deepEqual(s.did, [])
    assert.match(r.text, /changed while the owner decided/)
  })

  test('a single step still uses the yes when the same page loaded again while the card waited', async () => {
    const s = setup({ yes: true, onCard: page => { page.doc = 2 } })
    await s.run('browser_snapshot')
    assert.equal((await s.run('browser_click', { target: 5 })).isError, undefined)
    assert.deepEqual(s.did, ['click 5'])
  })

  test('a dialog stops the steps, before the first one and between two', async () => {
    const box: Element = { ref: 0, role: 'dialog', name: 'Leave?' }
    const open = (page: Page) => { page.elements = [box]; page.focus = 0; page.doc = undefined }
    const first = setup({ looks: false })
    await first.run('browser_snapshot')
    open(first.page)
    assert.match((await first.steps(NAME)).text, /dialog/)
    const later = setup({ onStep: (page, op) => { if (op === 'click') open(page) } })
    assert.match((await later.steps(WEEKLY, NAME)).text, /a dialog is open/)
    assert.deepEqual([first.did, later.did], [[], ['click 3']])
  })

  test('an extension too old to name its page cannot run several steps', async () => {
    const s = setup({ doc: 'none' }), r = await s.steps(NAME, CITY)
    assert.equal(r.isError, true)
    assert.match(r.text, /reload the Kage extension/)
    assert.deepEqual(s.did, [])
  })
})
