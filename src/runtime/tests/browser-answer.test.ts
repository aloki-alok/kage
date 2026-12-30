import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Task } from '../../core/task.ts'
import type { Element, Snapshot } from '../../core/browser-act.ts'
import { openLedgers } from '../ledger.ts'
import { sessionTools } from '../kage-tools.ts'
import { instantClock } from './instant-clock.ts'

const rows: Element[] = Array.from({ length: 12 }, (_, i) => ({ ref: i + 1, role: 'button', name: `Open row ${i + 1}` }))
const list: Snapshot = { title: 'Rows', url: 'https://rows.example.com/', elements: rows }
const opened: Snapshot = { ...list, elements: [...rows, { ref: 13, role: 'button', name: 'Close row' }] }

function setup(o: { after?: Snapshot; unreadableAfter?: boolean } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'kage-browser-answer-')), turn: Task[] = []
  let acted = false
  const browser = {
    block: ['bank.example.com'], clock: instantClock(),
    call: async (op: string) => {
      if (op === 'describe') return { url: list.url, el: rows[1] }
      if (op === 'snapshot') { if (acted && o.unreadableAfter) throw new Error('the tab is gone'); return acted ? o.after ?? opened : list }
      acted = true
      return op === 'open' ? { tabId: 9 } : {}
    },
  }
  const t = sessionTools({
    title: 'Kage', owner: () => 'UOWNER001', bot: {} as never, user: {} as never, botDm: () => 'DBOT', dir, ledgers: openLedgers(dir), send: () => true, memory: { own: '/own', owner: '/owner' }, handedOnly: () => false, turn: () => turn, browser,
  })
  const task = { type: 'task', content: 'Task from Sam: open row 2', fromOwner: true, meta: { channel: 'C1', thread_ts: '5.5', place: '#ops' }, origin: { channel: 'C1', ts: '5.5' } } as Task
  turn.push(task)
  t.onTask(task)
  return (name: string, args: Record<string, unknown> = {}, thread_ts = '5.5') => t.tools.find(x => x.name === name)!.run({ channel: 'C1', thread_ts, tab: 3, ...args })
}

describe('the answer to a browser step', () => {
  test('after a snapshot, a click answers with only what it changed', async () => {
    const run = setup()
    await run('browser_snapshot')
    const { text } = await run('browser_click', { target: 2 })
    assert.match(text, /^done\./)
    assert.match(text, /^\[13\] button "Close row"$/m)
    assert.doesNotMatch(text, /Open row 5/)
  })

  test('with no snapshot first, it lists the page', async () => {
    assert.match((await setup()('browser_click', { target: 2 })).text, /^\[5\] button "Open row 5"$/m)
  })

  test('a new tab answers with its id and its page', async () => {
    const { text } = await setup()('browser_tabs', { action: 'new', url: list.url })
    assert.match(text, /^done: opened as tab 9\./)
    assert.match(text, /^\[13\] button "Close row"$/m)
  })

  test('a step that ran is never reported as failed because the page could not be read after it', async () => {
    const r = await setup({ unreadableAfter: true })('browser_click', { target: 2 })
    assert.equal(r.isError, undefined)
    assert.match(r.text, /^done\. The page could not be read yet/)
  })

  test('a step that lands on a blocked site shows nothing of it', async () => {
    const { text } = await setup({ after: { title: 'Balance', url: 'https://bank.example.com/', elements: [{ ref: 1, role: 'button', name: 'Balance 900' }] } })('browser_click', { target: 2 })
    assert.doesNotMatch(text, /Balance|bank/)
  })
})
