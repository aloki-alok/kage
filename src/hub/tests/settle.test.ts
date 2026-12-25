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
  return { settler, ask, open, handled, looked, ledgers }
}

test('an owner reply in the thread moves its questions to probably handled, and no other thread', () => {
  const s = setup()
  s.ask('C1:1.1', 'Merge it?'); s.ask('C1:2.2', 'Which region?')
  s.settler.ownerReplied('C1', '1.1')
  assert.deepEqual(s.open(), ['Which region?'])
  assert.deepEqual(s.handled(), [['Merge it?', false, 'You replied in the thread']])
})

test('a merged pull request closes the questions that wait on it, and never one that only mentions it', async () => {
  const s = setup({ [PULL]: 'merged' })
  s.ask('C1:1.1', 'Merge the fix?', PULL); s.ask('C1:3.3', 'Merge it today?', PULL); s.ask('C1:2.2', `${PULL} is merged. Deploy it to prod?`)
  await s.settler.checkPulls()
  assert.deepEqual(s.open(), [`${PULL} is merged. Deploy it to prod?`])
  assert.deepEqual(s.handled().map(([, sure]) => sure), [true, true])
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

test('a question the owner took back stays open until they answer it, whatever Kage sees later', async () => {
  const s = setup({ [PULL]: 'merged' })
  s.ask('C1:1.1', 'Merge the fix?', PULL)
  await s.settler.checkPulls()
  assert.deepEqual(s.settler.reopen({ thread: 'C1:1.1', what: 'Merge the fix?' }), { text: 'Back on your list.' })
  await s.settler.checkPulls()
  s.settler.ownerReplied('C1', '1.1')
  assert.ok('refused' in s.settler.mark({ thread: 'C1:1.1', what: 'Merge the fix?', why: 'x' }))
  assert.deepEqual(s.open(), ['Merge the fix?'])
  assert.ok('refused' in s.settler.reopen({ thread: 'C1:1.1', what: 'Never asked' }))
})

test('a mark moves the question of the thread it names, not the same words in another, and never a permission', () => {
  const s = setup()
  s.ask('C1:1.1', 'Merge it?'); s.ask('C1:2.2', 'Merge it?')
  s.settler.mark({ thread: 'C1:2.2', what: 'Merge it?', why: 'Sam merged it' })
  assert.deepEqual(s.ledgers.text('waiting').trim().split('\n').at(-1)!.split('\t').slice(1), ['likely', 'C1:2.2', '', 'Merge it?', 'Sam merged it'])
  assert.deepEqual(s.open(), ['Merge it?'])
  assert.ok('refused' in s.settler.mark({ thread: 'C1:1.1', what: 'Gone?', why: 'x' }))
  s.ledgers.add('waiting', ['open', 'C1:3.3', '', 'May Sam restart it?', 'restart', 'staging', 'U1', 'restart it'])
  assert.match(JSON.stringify(s.settler.mark({ thread: 'C1:3.3', what: 'May Sam restart it?', why: 'x' })), /only the owner answers/)
})

test('a job cannot settle its own question about stopping it, so silence still pauses the job', () => {
  const s = setup()
  s.ledgers.add('waiting', ['open', 'C1:1.1', '', 'Stop the queue check?', '', '', '', '', '', '', '', '', '', 'ab12'])
  const said = s.settler.mark({ thread: 'C1:1.1', what: 'Stop the queue check?', why: 'no longer needed' })
  assert.match((said as { refused: string }).refused, /only the owner/)
  assert.deepEqual(s.open(), ['Stop the queue check?'])
})
