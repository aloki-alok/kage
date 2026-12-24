import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { handledAsks, type PullState } from '../../core/handled.ts'
import { openWaiting } from '../../core/ledgers.ts'
import { openLedgers } from '../../runtime/ledger.ts'
import { waitingSettler } from '../settle.ts'

const NOW = '2026-12-25T10:00:00.000Z', PULL = 'https://github.com/acme/shop/pull/12'

function setup(states: Record<string, PullState | undefined> = {}) {
  const ledgers = openLedgers(mkdtempSync(`${tmpdir()}/settle-`), () => NOW), looked: string[] = []
  const ask = (thread: string, what: string, pull = '') => ledgers.add('waiting', ['open', thread, '', what, '', '', '', '', '', '', '', '', pull])
  const settler = waitingSettler({ ledgers, pullState: async url => { looked.push(url); return states[url] } })
  const open = () => openWaiting(ledgers.text('waiting')).map(i => i.what)
  const handled = () => handledAsks(ledgers.text('waiting'), Date.parse(NOW)).map(h => [h.what, h.sure, h.why])
  return { settler, ask, open, handled, looked }
}

test('an owner reply in the thread moves its questions to probably handled, and no other thread', () => {
  const s = setup()
  s.ask('C1:1.1', 'Merge it?'); s.ask('C1:2.2', 'Which region?')
  s.settler.ownerReplied('C1', '1.1')
  assert.deepEqual(s.open(), ['Which region?'])
  assert.deepEqual(s.handled(), [['Merge it?', false, 'You replied in the thread']])
})

test('a merged pull request closes the question that waits on it, and only hints at one that names it', async () => {
  const s = setup({ [PULL]: 'merged' })
  s.ask('C1:1.1', 'Merge the fix?', PULL); s.ask('C1:2.2', `Is ${PULL} safe on Friday?`)
  await s.settler.checkPulls()
  assert.deepEqual(s.open(), [])
  assert.deepEqual(s.handled().map(([what, sure]) => [what, sure]).sort(), [[`Is ${PULL} safe on Friday?`, false], ['Merge the fix?', true]].sort())
  assert.deepEqual(s.looked, [PULL], 'one look for one pull request')
})

test('a pull request closed without a merge is only a hint, and one that is open or unreadable changes nothing', async () => {
  const closed = setup({ [PULL]: 'closed' })
  closed.ask('C1:1.1', 'Merge the fix?', PULL)
  await closed.settler.checkPulls()
  assert.equal(closed.handled()[0]![1], false)
  for (const state of ['open', undefined] as const) {
    const s = setup({ [PULL]: state })
    s.ask('C1:1.1', 'Merge the fix?', PULL)
    await s.settler.checkPulls()
    assert.deepEqual(s.open(), ['Merge the fix?'])
  }
})

test('a question the owner took back stays open while nothing new happens to its pull request', async () => {
  const s = setup({ [PULL]: 'merged' })
  s.ask('C1:1.1', 'Merge the fix?', PULL)
  await s.settler.checkPulls()
  assert.deepEqual(s.settler.reopen({ thread: 'C1:1.1', what: 'Merge the fix?' }), { text: 'Back on your list.' })
  await s.settler.checkPulls()
  assert.deepEqual(s.open(), ['Merge the fix?'])
  assert.ok('refused' in s.settler.reopen({ thread: 'C1:1.1', what: 'Never asked' }))
})

test('Kage may mark a question probably handled from its own thread or an owner task, and not from another chat', () => {
  const s = setup()
  s.ask('C1:1.1', 'Merge it?'); s.ask('C1:2.2', 'Which region?')
  assert.ok('refused' in s.settler.mark({ what: 'Merge it?', why: 'Done in another chat', from: 'C9:9.9', owner: false }))
  assert.deepEqual(s.open(), ['Merge it?', 'Which region?'])
  s.settler.mark({ what: 'Merge it?', why: 'Done in another chat', from: 'C9:9.9', owner: true })
  s.settler.mark({ what: 'Which region?', why: 'Settled above', from: 'C1:2.2', owner: false })
  assert.deepEqual(s.open(), [])
  assert.ok(s.handled().every(([, sure]) => sure === false))
  assert.ok('refused' in s.settler.mark({ what: 'Gone?', why: 'x', from: 'C1:1.1', owner: true }))
})
