import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MAIN_ROW, type SideRow, type Sidebar, type Wait } from '../../hub-client/sidebar.ts'
import { paletteItems, type PaletteSources } from '../palette-items.ts'
import { messageItems } from '../message-items.ts'

const chat = (n: number): SideRow => ({ kind: 'chat', key: `mac:chat-${n}`, title: `Chat number ${n}`, mark: 'idle', meta: '' })
const job = (n: number): SideRow => ({ kind: 'job', key: `job-${n}`, title: `Nightly job ${n}`, mark: 'idle', meta: '' })
const wait = (n: number): Wait => ({ id: `q${n}`, kind: 'question', key: `mac:chat-${n}`, headline: `Question ${n}`, at: n, row: chat(n) })
const sidebar: Sidebar = { pinned: MAIN_ROW, handled: [], needs: [], chats: [{ title: 'Today', rows: [1, 2, 3, 4, 5, 6, 7].map(chat) }], known: [], jobs: [1, 2, 3, 4, 5, 6].map(job), kagelets: [], connectors: [], archived: [] }
const none = () => {}
const sources: PaletteSources = { onClose: none, sidebar, waits: [1, 2, 3, 4, 5, 6].map(wait), onOpen: none, onNextWaiting: none, onNewChat: none, onConnectors: none, onSettings: none, onMarkUnread: none }
const labels = (query: string) => paletteItems(sources, query).map(i => i.label)

test('search finds the 6th chat, the 6th ask and the 6th automation, not only the first five', () => {
  assert.deepEqual(labels('number 6'), ['Chat number 6'])
  assert.deepEqual(labels('question 6'), ['Question 6'])
  assert.deepEqual(labels('nightly 6'), ['Nightly job 6'])
})

test('with no words typed each group still shows only its first five', () => {
  const groups = paletteItems(sources, '').map(i => i.group)
  assert.equal(groups.filter(g => g === 'Chats').length, 5)
  assert.equal(groups.filter(g => g === 'Needs you').length, 5)
  assert.equal(groups.filter(g => g === 'Automations').length, 5)
})

test('on a phone, search offers nothing the tabs already do', () => {
  const offered = paletteItems({ ...sources, phone: true }, '').map(i => i.label)
  assert.equal(offered.includes('Open Settings'), false)
  assert.equal(offered.includes('Next waiting item'), false)
  assert.equal(offered.includes('Open Connectors'), true)
  assert.equal(labels('settings').includes('Open Settings'), true)
})

test('on a phone, an app chat does not repeat its first message beside its name', () => {
  const mac: SideRow = { ...chat(9), connector: 'mac', place: 'Why did it fail?' }
  const hints = (phone: boolean) => paletteItems({ ...sources, phone, waits: [], sidebar: { ...sidebar, chats: [{ title: 'Today', rows: [mac] }] } }, 'number 9').map(i => i.hint)
  assert.deepEqual(hints(true), [undefined])
  assert.deepEqual(hints(false), ['Why did it fail?'])
})

test('on a phone, the right side of a row is its channel or repository, never a second title', () => {
  const at = (connector: string | undefined, place: string, title = 'Refund came back'): SideRow => ({ ...chat(9), title, place, ...(connector && { connector }) })
  const hint = (row: SideRow) => paletteItems({ ...sources, phone: true, waits: [], sidebar: { ...sidebar, chats: [{ title: 'Today', rows: [row] }] } }, row.title)[0]?.hint
  assert.equal(hint(at('slack', '#support')), '#support')
  assert.equal(hint(at('github', 'sam/shop')), 'sam/shop')
  assert.equal(hint(at(undefined, 'Why did it fail?')), undefined)
  assert.equal(hint(at('slack', 'Refund came back')), undefined)
})

test('an archived chat is found by its name, and says it is archived', () => {
  const put = { ...sources, sidebar: { ...sidebar, archived: [{ ...chat(40), title: 'Old invoice export' }] } }
  assert.deepEqual(paletteItems(put, 'invoice').map(i => [i.group, i.label]), [['Archived', 'Old invoice export']])
  assert.equal(paletteItems(put, '').some(i => i.group === 'Archived'), false)
})

test('a match says who said it, and two matches from the same moment stay two items', () => {
  const hit = { key: 'mac:chat-1', session: 's', at: 1, from: 'you', text: 'the walnut order' } as const
  const items = messageItems(sidebar, [{ ...hit, id: 'a', who: 'Bo Test' }, { ...hit, id: 'b' }, { ...hit, from: 'kage' }], 'Kage', none)
  assert.deepEqual(items.map(i => i.detail), ['Bo Test: the walnut order', 'You: the walnut order', 'Kage: the walnut order'])
  assert.equal(new Set(items.map(i => i.id)).size, 3)
})

test('archived chats stay out of an empty search, behind one row that finds them all', () => {
  const kept = { ...sources, sidebar: { ...sidebar, archived: [chat(41), chat(42)] } }
  const open = paletteItems(kept, '')
  assert.equal(open.some(i => i.group === 'Archived'), false)
  assert.equal(open.find(i => i.label === 'Archived chats')?.fill, 'archived')
  assert.deepEqual(paletteItems(kept, 'archived').filter(i => i.group === 'Archived').map(i => i.label), ['Chat number 41', 'Chat number 42'])
  assert.equal(labels('').includes('Archived chats'), false, 'no row when nothing is archived')
})

test('search offers the next waiting item only when one waits somewhere else', () => {
  const offers = (waits: Wait[], current?: SideRow) => paletteItems({ ...sources, waits, ...(current && { current }) }, '').some(i => i.label === 'Next waiting item')
  assert.equal(offers([]), false)
  assert.equal(offers([wait(1)], chat(1)), false)
  assert.equal(offers([wait(1)], chat(2)), true)
  assert.equal(offers([wait(1), wait(2)], chat(1)), true)
  assert.equal(offers([wait(1)]), true)
})
