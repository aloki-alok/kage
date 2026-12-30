import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { openLedgers } from '../../runtime/ledger.ts'
import { openWaiting } from '../../core/ledgers.ts'
import { calmNotices } from '../calm.ts'
import { morningEdit } from '../morning-edit.ts'
import { ownerDigests } from '../owner-digests.ts'
import { duePromises, promiseRow } from '../../core/promises.ts'
import { keptRow } from '../../core/thoughts.ts'
import type { Store } from '../../runtime/store.ts'
import type { ClaudeLogin } from '../../core/claude-login.ts'

const now = Date.parse('2026-11-10T05:10:00Z')
const fakeStore = () => { const kept = new Map<string, unknown>(); return { schedules: () => [], trustLines: () => [], save: (k: string, v: unknown) => void kept.set(k, v), load: (k: string) => kept.get(k) } as unknown as Store }
function setup(sent: boolean) {
  const dir = mkdtempSync(`${tmpdir()}/digests-`)
  let at = '2026-11-06T00:00:00Z'
  const ledgers = openLedgers(dir, () => at)
  ledgers.add('waiting', ['open', 'C1:1.1', 'l1', 'Merge the old PR?'])
  at = '2026-11-08T12:00:00Z'
  ledgers.add('waiting', ['open', 'C2:2.2', 'l2', 'Run the new check?'])
  const notes: string[] = []
  const d = ownerDigests({ dir, ledgers, store: fakeStore(), placeOf: k => k, costTracked: false, expireHours: () => 72, pauseJob: () => true,
    notify: async t => { notes.push(t); return sent } })
  return { d, ledgers, notes }
}

describe('the daily note carries the roundup', () => {
  const note = async (o: { on?: boolean; sent?: boolean } = {}) => {
    const dir = mkdtempSync(`${tmpdir()}/digests-`), notes: string[] = [], saved = new Map<string, unknown>(), mode = { on: true }
    const calm = calmNotices({ hide: (s: string) => s, saved: { load: k => saved.get(k), save: (k, v) => void saved.set(k, v) }, on: () => mode.on, now: () => now, logged: () => {} })
    calm.keep('job a', 'Two releases went out.\nfull text')
    mode.on = o.on ?? true
    await ownerDigests({ calm, dir, ledgers: openLedgers(dir, () => '2026-11-06T00:00:00Z'), store: fakeStore(), placeOf: k => k, costTracked: false, expireHours: () => 72, pauseJob: () => true, notify: async t => { notes.push(t); return o.sent ?? true } }).dailyNote(now)
    return { notes, calm }
  }
  test('kept news goes out once and can be read after', async () => {
    const s = await note()
    assert.match(s.notes[0]!, /1\. Two releases went out\./)
    assert.deepEqual([s.calm.note(), s.calm.more(1)], [undefined, 'Two releases went out.\nfull text'])
  })
  test('a note that did not reach the owner keeps its news for the next one', async () => {
    assert.match((await note({ sent: false })).calm.note()!.text, /Two releases/)
  })
  test('news kept before the owner turned the setting to all still goes out', async () => {
    const s = await note({ on: false })
    assert.match(s.notes.join(), /Two releases went out\.\nfull text/)
    assert.doesNotMatch(s.notes.join(), /more 1/)
    assert.equal(s.calm.note(), undefined)
  })
})

describe('the daily note is read again before it goes out', () => {
  const fine = { lines: [{ kind: 'needs', items: [2], text: 'Orders fail at checkout.' }, { kind: 'settled', items: [1], text: 'The monitor works again.' }] }
  const note = async (ask: () => Promise<string>, during?: (calm: ReturnType<typeof calmNotices>, ledgers: ReturnType<typeof openLedgers>) => void) => {
    const dir = mkdtempSync(`${tmpdir()}/digests-`), notes: string[] = [], saved = new Map<string, unknown>(), store = fakeStore()
    const calm = calmNotices({ hide: s => s, saved: { load: k => saved.get(k), save: (k, v) => void saved.set(k, v) }, on: () => true, now: () => now, logged: () => {} })
    calm.keep('job a', 'The monitor failed.\nfull monitor story')
    calm.keep('job b', 'Orders fail at checkout.')
    const ledgers = openLedgers(dir, () => '2026-11-09T12:00:00Z')
    ledgers.add('waiting', ['open', 'C1:1.1', 'l1', 'The catalog watch is paused, restart it? Run `kage schedule resume b1`'])
    const edit = morningEdit({ dir, ledgers, store, zone: () => 'UTC', hide: s => s, ask: async () => { during?.(calm, ledgers); return ask() } })
    const send = (at: number) => ownerDigests({ calm, edit, dir, ledgers, store, placeOf: k => k, costTracked: false, expireHours: () => 72, pauseJob: () => true, notify: async t => { notes.push(t); return true } }).dailyNote(at)
    await send(now)
    return { notes, calm, store, send }
  }
  test('trouble comes first, the waiting question keeps its own words, and more still reads what was settled', async () => {
    const s = await note(async () => JSON.stringify(fine)), n = s.notes[0]!
    assert.ok(n.indexOf('1. Orders fail at checkout.') < n.indexOf('The catalog watch is paused, restart it?'))
    assert.doesNotMatch(n, /The monitor failed/)
    assert.equal(n.split('Orders fail at checkout').length, 2)
    assert.match(s.calm.more(), /Settled: The monitor works again\./)
    assert.equal(s.calm.more(2), 'The monitor failed.\nfull monitor story')
  })
  test('a question answered during the rewrite is not in the note', async () => {
    const s = await note(async () => JSON.stringify(fine), (_calm, ledgers) => void ledgers.add('waiting', ['answered', 'C1:1.1', '', '']))
    assert.doesNotMatch(s.notes[0]!, /catalog watch/)
    assert.deepEqual(s.store.load('inbox'), [])
  })
  test('when the rewrite fails or answers badly, the plain roundup goes out with every item', async () => {
    for (const ask of [async () => { throw new Error('claude exited 1') }, async () => 'Here is your note!', async () => JSON.stringify({ lines: [{ kind: 'settled', items: [7], text: 'x' }] })]) {
      const s = await note(ask)
      assert.equal(s.notes.length, 1)
      for (const said of [/\*Roundup\*/, /Orders fail at checkout\./, /The monitor failed\./, /kage schedule resume b1/]) assert.match(s.notes[0]!, said)
    }
  })
  test('news that comes in during the rewrite waits for the next note', async () => {
    const s = await note(async () => JSON.stringify(fine), calm => void calm.keep('job c', 'Late news.'))
    assert.doesNotMatch(s.notes[0]!, /Late news/)
    assert.match(s.calm.note()!.text, /Late news/)
  })
})

describe('the daily note drops a question nobody answered in time', () => {
  test('a question past the limit is named once in the note, then closed', async () => {
    const s = setup(true)
    await s.d.dailyNote(now)
    assert.match(s.notes[0]!, /Dropped after 72 h\. Reply in its thread if one still matters \(1\)[\s\S]*Merge the old PR\?/)
    assert.match(s.notes[0]!, /Waiting on you \(1\)\*\n1\. <l2\|C2:2\.2>: Run the new check\?/)
    assert.doesNotMatch(s.notes[0]!.split('Waiting on you')[1]!.split('Dropped')[0]!, /Merge the old PR/)
    assert.deepEqual(openWaiting(s.ledgers.text('waiting')).map(i => i.what), ['Run the new check?'])
  })
  test('a question handled since the last note is named with its reason, and one from before is not', async () => {
    const dir = mkdtempSync(`${tmpdir()}/digests-`), notes: string[] = []
    let at = '2026-11-08T01:00:00Z'
    const ledgers = openLedgers(dir, () => at)
    for (const [thread, what] of [['C1:1.1', 'Merge it?'], ['C2:2.2', 'Which region?'], ['C3:3.3', 'Old one?']]) ledgers.add('waiting', ['open', thread!, `l-${thread}`, what!])
    ledgers.add('waiting', ['likely', 'C3:3.3', '', 'Old one?', 'You replied in the thread'])
    at = '2026-11-10T01:00:00Z'
    ledgers.add('waiting', ['settled', 'C1:1.1', '', 'Merge it?', 'The pull request was merged'])
    ledgers.add('waiting', ['likely', 'C2:2.2', '', 'Which region?', 'You replied in the thread'])
    await ownerDigests({ dir, ledgers, store: fakeStore(), placeOf: k => k, costTracked: false, expireHours: () => 72, pauseJob: () => true, notify: async t => { notes.push(t); return true } }).dailyNote(now)
    assert.match(notes[0]!, /Merge it\? \(The pull request was merged\)/)
    assert.match(notes[0]!, /Which region\? \(probably: You replied in the thread\)/)
    assert.doesNotMatch(notes[0]!, /Old one/)
  })
  type Ask = [thread: string, what: string, job?: string]
  const pausing = async (o: { sent?: boolean; refuse?: boolean; before?: string[]; during?: (add: (cells: string[]) => void) => void; asks: Ask[]; later?: Ask[] }) => {
    const dir = mkdtempSync(`${tmpdir()}/digests-`), notes: string[] = [], paused: string[] = []
    const ledgers = openLedgers(dir, () => '2026-11-06T00:00:00Z'), late = openLedgers(dir, () => '2026-11-10T05:09:00Z')
    const put = (to: typeof ledgers, asks: Ask[]) => { for (const [thread, what, job = ''] of asks) to.add('waiting', ['open', thread, 'https://x.test/p1', what, '', '', '', '', '', '', '', '', '', job]) }
    put(ledgers, o.asks); put(openLedgers(dir, () => '2026-11-09T12:00:00Z'), o.later ?? [])
    if (o.before) ledgers.add('waiting', o.before)
    const store = { ...fakeStore(), schedules: () => [{ id: 'ab12', key: 'dm' }, { id: 'cd34', key: 'C2:2.2' }] } as unknown as Store
    await ownerDigests({ dir, ledgers, store, placeOf: k => k, costTracked: false, expireHours: () => 72, pauseJob: id => { paused.push(id); return !o.refuse },
      notify: async t => { notes.push(t); if (notes.length === 1) o.during?.(cells => void late.add('waiting', cells)); return o.sent ?? true } }).dailyNote(now)
    return { notes, paused, open: openWaiting(ledgers.text('waiting')).map(i => i.what) }
  }
  test('a job whose question to stop it went unanswered is paused once the note is out, also a job of the DM', async () => {
    const asks: [string, string, string?][] = [['D1:', 'Stop the queue check?', 'ab12'], ['C3:3.3', 'Merge it?'], ['C4:4.4', 'Stop a job that is gone?', 'ef56']]
    const s = await pausing({ asks })
    assert.deepEqual([s.paused, s.notes.length], [['ab12'], 1])
    assert.match(s.notes[0]!, /Kage pauses these now, because you did not say whether to stop them \(1\)\*\n• <https:\/\/x\.test\/p1\|Stop the queue check\?> \(since 2026-11-06\)\. To bring it back: `kage schedule resume ab12`/)
    assert.match(s.notes[0]!, /Dropped after 72 h[\s\S]*Merge it\?[\s\S]*Stop a job that is gone\?/)
    assert.deepEqual((await pausing({ asks, sent: false })).paused, [])
  })
  test('a job that asks again in other words every day is still paused when the first question gets old', async () => {
    const s = await pausing({ asks: [['C2:2.2', 'Stop the export?', 'cd34'], ['C2:2.2', 'Which region?']], later: [['C2:2.2', 'Is the export still of use to you?', 'cd34'], ['C2:2.2', 'Which day?']] })
    assert.deepEqual(s.paused, ['cd34'])
    assert.deepEqual(s.open, ['Which region?', 'Which day?'])
  })
  test('two questions about one job pause it once and say nothing false', async () => {
    const s = await pausing({ asks: [['D1:', 'Stop the queue check?', 'ab12'], ['D1:', 'Is the queue check still useful?', 'ab12']] })
    assert.deepEqual([s.paused, s.notes.length], [['ab12'], 1])
  })
  test('a job stays on when the owner answered one of two questions about it, in any place', async () => {
    const s = await pausing({ asks: [['C2:2.2', 'Stop the export?', 'cd34'], ['D1:', 'Is the export still useful?', 'cd34']], before: ['answered', 'D1:', '', 'Is the export still useful?'] })
    assert.deepEqual([s.paused, s.notes.length], [[], 1])
    assert.match(s.notes[0]!, /Dropped after 72 h[\s\S]*Stop the export\?/)
  })
  test('a job stays on when the owner answers while the note goes out, or when it cannot be paused, and a second note says so', async () => {
    const asks: [string, string, string?][] = [['C2:2.2', 'Stop the export?', 'cd34']]
    const answered = await pausing({ asks, during: add => add(['answered', 'C2:2.2', '', '']) })
    assert.deepEqual(answered.paused, [])
    assert.match(answered.notes[1]!, /Job cd34 was not paused, so it still runs/)
    assert.match((await pausing({ asks, refuse: true })).notes[1]!, /Job cd34 was not paused, so it still runs/)
  })
  test('a thread that asks again while the note posts stays open', async () => {
    const dir = mkdtempSync(`${tmpdir()}/digests-`)
    const ledgers = openLedgers(dir, () => '2026-11-06T00:00:00Z')
    ledgers.add('waiting', ['open', 'C1:1.1', 'l1', 'Merge the old PR?'])
    const late = openLedgers(dir, () => '2026-11-10T05:09:00Z')
    const d = ownerDigests({ dir, ledgers, store: fakeStore(), placeOf: k => k, costTracked: false, expireHours: () => 72, pauseJob: () => true,
      notify: async () => { late.add('waiting', ['open', 'C1:1.1', 'l1', 'And the new one?']); return true } })
    await d.dailyNote(now)
    assert.deepEqual(openWaiting(ledgers.text('waiting')).map(i => i.what), ['Merge the old PR?', 'And the new one?'])
  })
  test('a note that failed to post closes nothing, so the retry names it again', async () => {
    const s = setup(false)
    await s.d.dailyNote(now)
    assert.equal(openWaiting(s.ledgers.text('waiting')).length, 2)
  })
})

describe('the daily note is an inbox with drafts (#854)', () => {
  test('a fresh item shows too, with its draft, and the list is kept for send and skip', async () => {
    const dir = mkdtempSync(`${tmpdir()}/digests-`)
    const ledgers = openLedgers(dir, () => '2026-11-10T01:00:00Z')
    ledgers.add('waiting', ['open', 'C3:3.3', 'l3', 'Sam asks to move the demo', '', '', '', '', 'Friday works if the build is green.'])
    const store = fakeStore(), notes: string[] = []
    await ownerDigests({ dir, ledgers, store, placeOf: k => k, costTracked: false, expireHours: () => 72, pauseJob: () => true, notify: async t => { notes.push(t); return true } }).dailyNote(now)
    assert.match(notes[0]!, /1\. <l3\|C3:3\.3>: Sam asks to move the demo\n {3}Draft: Friday works if the build is green\./)
    assert.match(notes[0]!, /`send 1`/)
    assert.deepEqual((store.load('inbox') as { thread: string }[]).map(i => i.thread), ['C3:3.3'])
  })
})

describe('each daily note leaves one line in kage logs (#433)', () => {
  test('a note that went out says what it held, and a day with nothing to say says so', async () => {
    const s = setup(true)
    await s.d.dailyNote(now)
    const quiet = setup(true)
    quiet.ledgers.add('waiting', ['answered', 'C1:1.1', '', ''])
    quiet.ledgers.add('waiting', ['answered', 'C2:2.2', '', ''])
    await quiet.d.dailyNote(now)
    const note = (l: typeof s.ledgers) => l.events('2026-11-08').filter(e => e.kind === 'daily-note').map(e => e.detail)
    assert.deepEqual(note(s.ledgers), ['2026-11-10 sent: 1 waiting, 1 dropped'])
    assert.deepEqual(note(quiet.ledgers), ['2026-11-10 nothing to say'])
  })
  test('a note that did not go out leaves no line, so the next run tries again', async () => {
    const s = setup(false)
    await s.d.dailyNote(now)
    assert.deepEqual(s.ledgers.events('2026-11-08').filter(e => e.kind === 'daily-note'), [])
  })
})

describe('the daily note lists each step Kage took alone (#667)', () => {
  test('a step in the last day is named with the line that allowed it, and an older one is not', async () => {
    const dir = mkdtempSync(`${tmpdir()}/digests-`)
    let clock = '2026-11-07T10:00:00Z'
    const ledgers = openLedgers(dir, () => clock)
    ledgers.add('trust-steps', ['C1:1.1', 'UTEAM0001', 'prod-read', 'old.example.test', 'T1'])
    clock = '2026-11-09T20:00:00Z'
    ledgers.add('trust-steps', ['C1:2.2', 'UTEAM0001', 'prod-read', 'db.example.test', 'T2'])
    const notes: string[] = []
    const d = ownerDigests({ dir, ledgers, store: fakeStore(), placeOf: k => k, costTracked: false, expireHours: () => 72, pauseJob: () => true, notify: async t => { notes.push(t); return true } })
    await d.dailyNote(now)
    assert.match(notes[0]!, /Steps Kage took on its own \(1\)[\s\S]*db\.example\.test \(line T2\)/)
    assert.doesNotMatch(notes[0]!, /old\.example\.test/)
    assert.match(ledgers.events('2026-11-09').filter(e => e.kind === 'daily-note').map(e => e.detail).join(), /1 steps/)
  })
})

describe('the daily note proposes a yes the owner keeps giving once, one time only (#793)', () => {
  test('three yes once to one step are proposed with the command that saves them, and the next note does not repeat it', async () => {
    const dir = mkdtempSync(`${tmpdir()}/digests-`)
    const ledgers = openLedgers(dir, () => '2026-11-09T20:00:00Z')
    const at = (d: number) => new Date(now - d * 86_400_000).toISOString()
    const lines = [1, 2, 3].map(d => ({ id: `T${d}`, who: 'UTEAM0001', kind: 'step', reach: '_plans/x/run.py@0123456789ab', answer: 'yes' as const, once: true, link: 'l', at: at(d), state: 'live' }))
    const notes: string[] = []
    const d = ownerDigests({ dir, ledgers, store: { ...fakeStore(), trustLines: () => lines } as unknown as Store, placeOf: k => k, costTracked: false, expireHours: () => 72, pauseJob: () => true, notify: async t => { notes.push(t); return true } })
    await d.dailyNote(now)
    assert.match(notes[0]!, /kage trust add UTEAM0001 step _plans\/x\/run\.py@0123456789ab/)
    await d.dailyNote(now + 86_400_000)
    assert.equal(notes.filter(n => /kage trust add/.test(n)).length, 1)
  })
})

describe('a promise the dream found comes back on its day (#855)', () => {
  test('a promise due today is in the note once, and one due later waits', async () => {
    const dir = mkdtempSync(`${tmpdir()}/digests-`)
    const ledgers = openLedgers(dir, () => '2026-11-09T03:00:00Z')
    ledgers.add('promises', promiseRow({ key: 'C1:1.1', quote: "I'll check the deploy tomorrow", what: 'Check the deploy', due: '2026-11-10' }))
    ledgers.add('promises', promiseRow({ key: 'C2:2.2', quote: "I'll send it on Friday", what: 'Send the report', due: '2026-11-13' }))
    const notes: string[] = []
    const d = ownerDigests({ dir, ledgers, store: fakeStore(), placeOf: k => k, costTracked: false, expireHours: () => 72, pauseJob: () => true, notify: async t => { notes.push(t); return true } })
    await d.dailyNote(now)
    assert.match(notes[0]!, /You said you would \(1\)\*\n• C1:1\.1: Check the deploy/)
    assert.doesNotMatch(notes[0]!, /Send the report/)
    assert.deepEqual(duePromises(ledgers.text('promises'), '2026-11-13').map(p => p.what), ['Send the report'])
  })
})

describe('a thought with a day comes back in the daily note', () => {
  test('it is in the note once, and one with no day stays quiet', async () => {
    const dir = mkdtempSync(`${tmpdir()}/digests-`)
    const ledgers = openLedgers(dir, () => '2026-11-09T03:00:00Z')
    ledgers.add('thoughts', keptRow({ id: 'a1', kind: 'todo', day: '2026-11-10', text: 'book the dentist' }))
    ledgers.add('thoughts', keptRow({ id: 'a2', kind: 'note', day: '', text: 'the hall could be green' }))
    const notes: string[] = []
    let up = false
    const d = ownerDigests({ dir, ledgers, store: fakeStore(), placeOf: k => k, costTracked: false, expireHours: () => 72, pauseJob: () => true, notify: async t => { notes.push(t); return up } })
    await d.dailyNote(now)
    up = true
    await d.dailyNote(now)
    assert.equal(notes.filter(n => n.includes('book the dentist')).length, 2, 'a note that did not arrive is sent again')
    await d.dailyNote(now + 86_400_000)
    assert.equal(notes.filter(n => n.includes('book the dentist')).length, 2)
    assert.equal(notes.some(n => n.includes('green')), false)
  })
})

describe('a mention the owner left unanswered for 2 hours is in the note once (#854)', () => {
  test('an old unanswered mention is listed and then marked shown, an answered one is not', async () => {
    const dir = mkdtempSync(`${tmpdir()}/digests-`)
    const ledgers = openLedgers(dir, () => '2026-11-10T01:00:00Z')
    ledgers.add('mentions', ['mention', 'C1:1.1', 'UTEAM0001', '<@UOWNER001> billing bug?'])
    ledgers.add('mentions', ['mention', 'C2:2.2', 'UTEAM0002', '<@UOWNER001> deploy window?'])
    ledgers.add('mentions', ['reply', 'C2:2.2'])
    const notes: string[] = []
    const d = ownerDigests({ dir, ledgers, store: fakeStore(), placeOf: k => k, costTracked: false, expireHours: () => 72, pauseJob: () => true, notify: async t => { notes.push(t); return true } })
    await d.dailyNote(now)
    assert.match(notes[0]!, /Mentioned, no reply from you \(1\)\*\n• <@UTEAM0001> in C1:1\.1: <@UOWNER001> billing bug\?/)
    assert.doesNotMatch(notes[0]!, /deploy window/)
    assert.match(ledgers.text('mentions'), /\tshown\tC1:1\.1/)
  })
})

describe('the daily note warns before the Claude login ends', () => {
  const noteFor = async (login: ClaudeLogin) => {
    const dir = mkdtempSync(`${tmpdir()}/digests-`), notes: string[] = [], ledgers = openLedgers(dir, () => '2026-11-10T05:00:00Z')
    await ownerDigests({ dir, ledgers, store: fakeStore(), placeOf: k => k, costTracked: false, expireHours: () => 72, pauseJob: () => true,
      notify: async t => { notes.push(t); return true }, claudeLogin: async () => login }).dailyNote(now)
    return { notes, logged: ledgers.events('2026-11-10').filter(e => e.kind === 'daily-note').map(e => e.detail).join() }
  }
  test('a token 10 days from its end is named in the note with its fix, even on a day with nothing else', async () => {
    const { notes, logged } = await noteFor({ kind: 'token', savedAt: now - 355 * 86_400_000 })
    assert.match(notes[0]!, /Kage's own Claude login ends on 2026-11-20, in 10 days\. Run claude setup-token, then kage login/)
    assert.match(logged, /sent: claude login/)
  })
  test('a login far from its end adds nothing', async () => {
    const { notes, logged } = await noteFor({ kind: 'token', savedAt: now - 10 * 86_400_000 })
    assert.deepEqual(notes, [])
    assert.match(logged, /nothing to say/)
  })
  test('a token saved before Kage counted its year asks, in the note, to be saved again', async () => {
    const { notes } = await noteFor({ kind: 'token' })
    assert.match(notes[0]!, /saved before Kage counted its year.*Run claude setup-token, then kage login/)
  })
})

test('private commitments retry in the app after a failed save even when the general digest already went out', async () => {
  const dir = mkdtempSync(`${tmpdir()}/app-digest-`)
  const ledgers = openLedgers(dir)
  ledgers.add('promises', ['app', 'dm', '2026-11-10', 'read the draft', "I'll read the draft tomorrow"])
  const posts: string[] = [], saved: string[] = []
  let ready = false, attempts = 0
  const d = ownerDigests({ dir, ledgers, store: fakeStore(), placeOf: k => k, costTracked: false, expireHours: () => 72, pauseJob: () => true,
    notify: async text => { posts.push(text); return true },
    app: { zone: () => 'America/New_York', save: text => { attempts++; if (ready) saved.push(text); return ready } } })
  await d.dailyNote(now)
  assert.equal(attempts, 0)
  await d.dailyNote(Date.parse('2026-11-10T14:00:00Z'))
  assert.equal(attempts, 1)
  ready = true
  await d.dailyNote(Date.parse('2026-11-10T14:10:00Z'))
  await d.dailyNote(Date.parse('2026-11-10T14:20:00Z'))
  assert.deepEqual(saved, ['You planned to read the draft (today).'])
  assert.ok(!posts.join('').includes('draft'))
})
