import { test } from 'node:test'
import assert from 'node:assert/strict'
import { RUN_CELLS, describeRuns, parseRuns } from '../runs.ts'
import { traceLines } from '../trace.ts'
import { indicatorShift, nextTab } from '../tabs-math.ts'

test('a run strip always has 16 cells, newest on the right, empty ones on the left', () => {
  assert.equal(parseRuns('oox').length, RUN_CELLS)
  assert.deepEqual(parseRuns('oox').slice(-3), ['ok', 'ok', 'failed'])
  assert.equal(parseRuns('oox')[0], 'none')
  assert.deepEqual(parseRuns(''), Array(RUN_CELLS).fill('none'))
})

test('a strip longer than 16 keeps only the last 16 runs', () => {
  const cells = parseRuns('x' + 'o'.repeat(16))
  assert.equal(cells.length, RUN_CELLS)
  assert.ok(cells.every(c => c === 'ok'))
})

test('the strip says in words how many runs failed, and says so when there are none', () => {
  assert.equal(describeRuns(parseRuns('oooxoooooxoooooo')), 'Last 16 runs: 14 ok, 2 failed')
  assert.equal(describeRuns(parseRuns('ooo')), 'Last 3 runs: 3 ok, 0 failed')
  assert.equal(describeRuns(parseRuns('')), 'No runs yet')
})

test('trace lines branch with ├─ and close the last one with └─', () => {
  assert.deepEqual(traceLines(['read 135 failed runs', 'found PR #2816', 'patched 4 nodes']), ['├─ read 135 failed runs', '├─ found PR #2816', '└─ patched 4 nodes'])
  assert.deepEqual(traceLines(['only step']), ['└─ only step'])
  assert.deepEqual(traceLines([]), [])
})

test('the tab indicator moves one full width per tab', () => {
  assert.equal(indicatorShift(0), 'translateX(0%)')
  assert.equal(indicatorShift(2), 'translateX(200%)')
  assert.equal(indicatorShift(-1), 'translateX(0%)')
})

test('arrow keys wrap around the tabs, Home and End jump, other keys stay', () => {
  assert.equal(nextTab(3, 2, 'ArrowRight'), 0)
  assert.equal(nextTab(3, 0, 'ArrowLeft'), 2)
  assert.equal(nextTab(3, 1, 'Home'), 0)
  assert.equal(nextTab(3, 1, 'End'), 2)
  assert.equal(nextTab(3, 1, 'a'), 1)
  assert.equal(nextTab(0, 0, 'ArrowRight'), -1)
})
