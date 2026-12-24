import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { ChatItem } from '../../hub-client/chat.ts'
import { clickWork, workView } from '../work-view.ts'

const work = (key: string): ChatItem => ({ kind: 'work', key, at: 0, summary: 'Ran 1 command', state: 'done', steps: [{ id: `${key}-1`, tool: 'Bash', title: 'ls', detail: 'ls' }] })
const items: ChatItem[] = [work('older'), { kind: 'reply', key: 'r', text: 'done', at: 1 }, work('latest')]

test('an older work row the owner opens shows its steps, not only a turned chevron', () => {
  const view = workView(items, 'older', new Set())
  assert.deepEqual(view(items[0]!), { open: true, steps: true })
  assert.deepEqual(view(items[2]!), { open: false, steps: false })
})

test('the latest work row starts open with its steps, and closes when the owner closes it', () => {
  assert.deepEqual(workView(items, undefined, new Set())(items[2]!), { open: true, steps: true })
  assert.deepEqual(workView(items, undefined, new Set(['latest']))(items[2]!), { open: false, steps: false })
  assert.deepEqual(workView(items, undefined, new Set())(items[0]!), { open: false, steps: false })
})

test('the latest work row closes on one click after it was closed and opened again', () => {
  const shown = (state: { open: string | undefined; closed: ReadonlySet<string> }) => workView(items, state.open, state.closed)(items[2]!).open
  let state = { open: undefined as string | undefined, closed: new Set<string>() as ReadonlySet<string> }
  const seen = [shown(state)]
  for (let click = 0; click < 4; click++) { state = clickWork(items, state, 'latest'); seen.push(shown(state)) }
  assert.deepEqual(seen, [true, false, true, false, true])
})

test('closing an older work row leaves the latest closed, not open again by default', () => {
  const open = (state: { open: string | undefined; closed: ReadonlySet<string> }) => items.filter(i => workView(items, state.open, state.closed)(i).open).map(i => i.key)
  let state = { open: undefined as string | undefined, closed: new Set<string>() as ReadonlySet<string> }
  state = clickWork(items, state, 'older')
  assert.deepEqual(open(state), ['older'])
  state = clickWork(items, state, 'older')
  assert.deepEqual(open(state), [])
})
