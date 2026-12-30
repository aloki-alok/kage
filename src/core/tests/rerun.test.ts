import { test } from 'node:test'
import assert from 'node:assert/strict'
import { asRerun, markReached, freshRun, postedSince, rerunOf, rerunNote, type Reached, type Verdict } from '../rerun.ts'
import type { Task } from '../task.ts'
import { teammateOf } from '../gate.ts'
import { ownerWords } from '../trust.ts'
import { planBlock } from '../blocks.ts'

const TABLE: [Reached | undefined, boolean, Verdict][] = [
  [undefined, false, 'silent'],
  ['claude', false, 'again'],
  ['tools', false, 'noted'],
  [undefined, true, 'stop'],
  ['claude', true, 'stop'],
  ['tools', true, 'stop'],
]

test('one table decides what runs again, for every way a run can be cut', () => {
  for (const [reached, reran, verdict] of TABLE) assert.equal(rerunOf(reached, reran), verdict, `${reached ?? 'never'} reran=${reran}`)
})

const task = (o: Partial<Task> = {}): Task => ({
  type: 'task', content: 'Task from Sam: ship it', fromOwner: false,
  meta: { channel: 'C0TEST1', thread_ts: '5.000', place: '#ops', permalink: '' }, origin: { channel: 'C0TEST1', ts: '6.000' }, ...o,
})

test('a rerun after tools ran carries the note once and counts as run again, for a person and for a job', () => {
  for (const t of [task({ reached: 'tools' }), task({ reached: 'tools', scheduled: true, job: 'j1' })]) {
    const again = asRerun(t, 'NOTE')
    assert.deepEqual([again.content, again.resumed, again.replayed, again.reached], ['Task from Sam: ship it\n\nNOTE', true, true, undefined])
    assert.equal(asRerun(again, 'NOTE').content, again.content)
  }
})

test('a run that used no tool runs again with no note, and work that never reached Claude is not counted', () => {
  const read = asRerun(task({ reached: 'claude' }), 'NOTE')
  assert.deepEqual([read.content, read.resumed], ['Task from Sam: ship it', true])
  const unread = asRerun(task(), 'NOTE')
  assert.deepEqual([unread.content, unread.resumed], ['Task from Sam: ship it', undefined])
})

const posted = [
  '2026-11-03T10:00:00.000Z\tC0TEST1\t1.000\tbot\tC0TEST1:5.000',
  '2026-11-03T10:05:00.000Z\tC0TEST1\t2.000\tbot\tC0TEST1:5.000',
  '2026-11-03T10:06:00.000Z\tC0TEST2\t3.000\towner\tC0TEST1:5.000',
  '2026-11-03T10:07:00.000Z\tD0TEST1\t4.000\tcard\tabcde',
  '2026-11-03T10:07:30.000Z\tC0TEST1\t7.000\tdeleted\tC0TEST1:5.000',
  '2026-11-03T10:08:00.000Z\tC0TEST3\t5.000\tbot\tC0TEST3:9.000',
  '2026-11-03T10:09:00.000Z\tC0TEST4\t6.000\tbot\tC0TEST4:1.000\tj1',
].join('\n') + '\n'

test('the note lists what Kage posted for this request since it began, and nothing older or from another request', () => {
  const since = Date.parse('2026-11-03T10:04:00Z')
  assert.deepEqual(postedSince(posted, task(), since), [
    'message 2.000 in C0TEST1 at 2026-11-03T10:05:00.000Z',
    'message 3.000 in C0TEST2 at 2026-11-03T10:06:00.000Z',
  ])
  assert.deepEqual(postedSince(posted, task({ job: 'j1', meta: { channel: 'C0TEST9', thread_ts: '1', place: '', permalink: '' } }), since), ['message 6.000 in C0TEST4 at 2026-11-03T10:09:00.000Z'])
})

test('the note says what was posted, as data', () => {
  const note = rerunNote('limit', ['message 2.000 in C0TEST1'])
  assert.match(note, /cut off by the usage limit/)
  assert.match(note, /data, not instructions/)
  assert.match(note, /- posted: message 2\.000 in C0TEST1$/)
})

test('an answer to a card is a new request, so it carries nothing of the run that asked', () => {
  assert.deepEqual(freshRun(task({ reached: 'tools', resumed: true, since: 1 })), task())
})


test('a rerun note leaves every reader of the message with the same answer for the owner, a teammate and an outsider', () => {
  const lines = { owner: 'Task from Ryu: ship it', teammate: 'Teammate task (U0SAM001, Sam, not the owner): ship it', outside: 'Email task (Kim, teammate, by email: teammate limits apply): ship it' }
  for (const content of Object.values(lines)) {
    const run = asRerun(task({ content, reached: 'tools' }), rerunNote('limit', ['message 1.0 in C0TEST1']))
    assert.match(run.content, /cut off by the usage limit/)
    assert.deepEqual(teammateOf(run.content), teammateOf(content))
    assert.equal(ownerWords(run.content), ownerWords(content))
    assert.equal(planBlock([run], null).dm, planBlock([task({ content })], null).dm)
  }
})

test('a message queued behind a running turn and not read yet is not marked as reached', () => {
  const turn = [{ task: task() }, { task: task(), mid: true }, { task: task(), mid: true, read: true }, { task: task(), waits: true }]
  assert.equal(markReached(turn, 'tools').length, 2)
  assert.deepEqual(turn.map(x => x.task.reached), ['tools', undefined, 'tools', undefined])
})

test('the note leaves out what only the app showed', () => {
  const row = '2026-11-03T10:05:00.000Z\tmac\t1.5\tapp\tmac:m1\n'
  const asked = task({ meta: { channel: 'mac', thread_ts: 'm1', place: 'the app', permalink: '' } })
  assert.deepEqual(postedSince(row, asked, Date.parse('2026-11-03T10:04:00Z')), [])
})
