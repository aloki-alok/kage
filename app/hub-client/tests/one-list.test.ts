import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MAIN_ROW, type SideRow, type Sidebar } from '../sidebar.ts'
import { oneList } from '../one-list.ts'

const NOW = Date.UTC(2026, 11, 18, 12)
const chat = (key: string, at: number, extra: Partial<SideRow> = {}): SideRow => ({ kind: 'chat', key, title: `Chat ${key}`, mark: 'channel', connector: 'slack', place: '#support', meta: '5m', opens: [key], at, ...extra })
const job: SideRow = { kind: 'job', key: 'j1', title: 'Uptime check', mark: 'watch', meta: '', opens: [], info: { kind: 'job', id: 'j1', place: '#ops', when: 'every hour', blocked: [], prompt: 'check', paused: false, trigger: 'http' } }
const sched: SideRow = { kind: 'job', key: 'j2', title: 'Morning digest', mark: 'sched', meta: '', opens: [], info: { kind: 'job', id: 'j2', place: '#ops', when: 'every weekday at 9:00', blocked: [], prompt: 'digest', paused: false } }
const needs: SideRow = { kind: 'needs', key: 'C0TEST1:1.2', title: 'Refund this order?', mark: 'needs', meta: '2m', opens: [], at: NOW - 60_000 }
const sidebar = (chats: SideRow[]): Sidebar => ({ pinned: MAIN_ROW, handled: [], needs: [needs], chats: [{ title: 'Today', rows: chats }], known: [], jobs: [job, sched], kagelets: [], connectors: [], archived: [] })
const unseen = () => 0

test('Kage is pinned and never in the list, and a question is never a row of its own', () => {
  const list = oneList(sidebar([chat('a', NOW - 1000)]), { decisions: 2, now: NOW, seen: unseen })
  assert.equal(list.decisions, 2)
  assert.ok(list.rows.every(r => r.row.kind !== 'main' && r.row.kind !== 'needs'))
})

test('one row per thing, even when two groups hold the same chat', () => {
  const twice = sidebar([chat('a', NOW - 1000)])
  twice.chats.push({ title: 'Waiting', rows: [chat('a', NOW - 1000)] })
  assert.equal(oneList(twice, { decisions: 0, now: NOW, seen: unseen }).rows.filter(r => r.row.key === 'a').length, 1)
})

test('newest activity comes first, and work running now leads', () => {
  const rows = oneList(sidebar([chat('old', NOW - 9_000_000), chat('new', NOW - 1000), chat('busy', NOW - 99_000_000, { mark: 'work' })]), { decisions: 0, now: NOW, seen: unseen }).rows
  assert.deepEqual(rows.slice(0, 3).map(r => r.row.key), ['busy', 'new', 'old'])
})

test('the second line says where each thing lives', () => {
  const rows = oneList(sidebar([chat('a', NOW), chat('m', NOW, { connector: 'mac', mark: 'mac', place: 'Mac' }), chat('g', NOW, { connector: 'github', mark: 'code', place: 'acme/web#12' })]), { decisions: 0, now: NOW, seen: unseen }).rows
  const place = (key: string) => rows.find(r => r.row.key === key)!.place
  assert.equal(place('a'), 'In #support')
  assert.equal(place('m'), 'Chat on this Mac')
  assert.equal(place('g'), 'acme/web#12')
  assert.equal(place('j1'), 'Runs every hour')
  assert.equal(place('j2'), 'Runs every weekday at 9:00')
})

test('each row names its kind for the icon', () => {
  const rows = oneList(sidebar([chat('a', NOW), chat('g', NOW, { connector: 'github', mark: 'code' })]), { decisions: 0, now: NOW, seen: unseen }).rows
  const kind = (key: string) => rows.find(r => r.row.key === key)!.kind
  assert.equal(kind('a'), 'slack')
  assert.equal(kind('g'), 'github')
  assert.equal(kind('j1'), 'check')
  assert.equal(kind('j2'), 'schedule')
})

test('a chat with news since the owner last looked is unread, unless it is open', () => {
  const seen = (key: string) => (key === 'a' ? NOW : 0)
  const rows = oneList(sidebar([chat('a', NOW - 1000), chat('b', NOW - 1000), chat('c', NOW - 1000)]), { decisions: 0, now: NOW, seen, selected: 'chat:c' }).rows
  const unread = (key: string) => rows.find(r => r.row.key === key)!.unread
  assert.equal(unread('a'), false)
  assert.equal(unread('b'), true)
  assert.equal(unread('c'), false)
})

test('a paused or failing job says so on its second line', () => {
  const paused = { ...sched, mark: 'pause' as const, info: { ...sched.info!, paused: true } as SideRow['info'] }
  const s = sidebar([]); s.jobs = [paused]
  assert.equal(oneList(s, { decisions: 0, now: NOW, seen: unseen }).rows[0]!.place, 'Paused')
})

test('a row is marked when its task needs the owner, and only then', () => {
  const rows = oneList(sidebar([chat('asks', NOW, { mark: 'needs' }), chat('quiet', NOW)]), { decisions: 0, now: NOW, seen: unseen }).rows
  const needsOwner = (key: string) => rows.find(r => r.row.key === key)!.needs
  assert.equal(needsOwner('asks'), true)
  assert.equal(needsOwner('quiet'), false)
  assert.equal(needsOwner('j1'), false)
})

test('a row Kage is working on says Working and is marked working, so the time font is not used for the word', () => {
  const rows = oneList(sidebar([chat('idle', NOW - 1000), chat('busy', NOW - 2000, { mark: 'work' })]), { decisions: 0, now: NOW, seen: unseen }).rows
  const busy = rows.find(r => r.row.key === 'busy')!
  const idle = rows.find(r => r.row.key === 'idle')!
  assert.equal(busy.time, 'Working')
  assert.equal(busy.working, true)
  assert.equal(idle.working, false)
})

test('on a phone a second line is only the last message, and a paused or failed job says so at the end', () => {
  const mac = { connector: 'mac', mark: 'mac', place: 'Mac' } as const
  const stopped: SideRow = { ...job, key: 'j3', info: { ...job.info!, kind: 'job', paused: true } as SideRow['info'] }
  const rows = oneList({ ...sidebar([chat('said', NOW, { ...mac, preview: 'Done. The report is in your files.' }), chat('quiet', NOW, mac), chat('s', NOW)]), jobs: [stopped] }, { decisions: 0, now: NOW, seen: unseen, phone: true }).rows
  const at = (key: string) => rows.find(r => r.row.key === key)!
  assert.equal(at('said').place, 'Done. The report is in your files.')
  assert.equal(at('quiet').place, '')
  assert.equal(at('s').place, '')
  assert.equal(at('j3').place, '')
  assert.equal(at('j3').time, 'Paused')
})

test('a pinned chat stays at the top, above newer chats and work running now', () => {
  const rows = oneList(sidebar([chat('new', NOW - 1000), chat('busy', NOW, { mark: 'work' }), chat('kept', NOW - 99_000_000, { pinned: true })]), { decisions: 0, now: NOW, seen: unseen }).rows
  assert.deepEqual(rows.slice(0, 3).map(r => r.row.key), ['kept', 'busy', 'new'])
  assert.deepEqual(rows.slice(0, 3).map(r => r.pinned), [true, false, false])
})

test('a read chat stays read while its session goes quiet, and only a newer reply makes it unread', () => {
  const live = { ...chat('a', NOW + 40), replyAt: NOW - 5000 };
  const unread = (row: SideRow, seenAt: number) => oneList(sidebar([row]), { decisions: 0, now: NOW, seen: () => seenAt }).rows[0]!.unread;
  assert.equal(unread(live, NOW), false)
  assert.equal(unread({ ...live, replyAt: NOW + 1 }, NOW), true)
  assert.equal(unread({ ...live, replyAt: 0 }, NOW), false)
  assert.equal(unread({ ...live, replyAt: 0 }, 0), true, 'marked as unread by hand')
})

test('a job that waits for an answer is not said to run it', () => {
  const waiting: SideRow = { ...sched, info: { kind: 'job', id: 'j2', place: '#ops', when: 'awaiting an answer', blocked: [], prompt: 'digest', paused: false } }
  const rows = oneList({ ...sidebar([]), jobs: [waiting] }, { decisions: 0, now: NOW, seen: unseen }).rows
  assert.deepEqual(rows.map(r => r.place), ['Awaiting an answer'])
})
