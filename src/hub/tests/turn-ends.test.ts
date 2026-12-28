import { test } from 'node:test'
import assert from 'node:assert/strict'
import { turnEnds } from '../turn-ends.ts'
import { parkable } from '../../core/messages.ts'
import type { Task } from '../../core/task.ts'

const task = (ts: string, o: Partial<Task> = {}, channel = 'C0TEST1'): Task => ({
  type: 'task', content: 'Task from Sam: merge it', fromOwner: false,
  meta: { channel, thread_ts: '5.000', place: '#ops', permalink: '' }, origin: { channel, ts }, ...o,
})

function hub(posted = '', stoppers: string[] = [], hide?: (s: string) => string) {
  const marks: string[] = [], said: string[] = [], told: string[] = []
  const mark = (name: string) => (t: Task) => { marks.push(`${name} ${t.origin.ts}`) }
  const ran: string[] = []
  const noted: string[] = []
  const woken: [string, Task][] = [], over: string[] = [], well: boolean[] = []
  const ends = turnEnds({
    over: (t, ok) => { over.push(t.origin.ts); well.push(ok) }, where: t => ({ whatsapp: 'the WhatsApp chat "Sam"', email: 'the email "Invoice" from kim@example.com' })[t.meta.channel] ?? t.meta.place,
    note: (t, text) => noted.push(`${t.meta.thread_ts} ${t.origin.ts} ${text}`),
    mayStop: (by, key) => stoppers.includes(`${by} ${key}`),
    handed: () => {}, jobRan: (id, ok) => ran.push(`${id} ${ok}`),
    wake: (key, t) => { woken.push([key, t]) },
    marks: { seen: mark('seen'), cut: mark('cut'), stopped: mark('stopped') }, posted: () => posted,
    say: (t, text) => said.push(`${t.meta.thread_ts} ${text}`), tellOwner: text => told.push(text), hide: hide ?? (s => s),
  })
  return { ends, marks, said, told, ran, woken, noted, over, well }
}

test('a finished turn nobody answered is marked seen', () => {
  const h = hub()
  h.ends.ended([task('6.000')])
  assert.deepEqual(h.marks, ['seen 6.000'])
})

test('every task that ends, well or badly, is said to be over, so a chat that waits for it goes on', () => {
  const h = hub()
  h.ends.ended([task('6.000', {}, 'whatsapp')])
  h.ends.cut([task('7.000', {}, 'whatsapp')], 'failed')
  h.ends.cut([task('8.000', {}, 'whatsapp')], 'stopped')
  assert.deepEqual(h.over, ['6.000', '7.000', '8.000'])
  assert.deepEqual(h.well, [true, false, false])
})

test('an email or WhatsApp task that ended with no reply is told to the owner, with what it wrote', () => {
  const h = hub(), end = (tasks: Task[], wrote: string) => h.ends.ended(tasks, undefined, { tasks, wrote })
  end([task('6.000', {}, 'whatsapp'), task('7.000', {}, 'whatsapp')], 'Friday works.')
  end([task('8.000', {}, 'email')], '  ')
  assert.equal(h.told.length, 2)
  assert.match(h.told[0]!, /^the WhatsApp chat "Sam": I finished and sent nothing there\. I wrote:\nFriday works\.$/)
  assert.match(h.told[1]!, /^the email "Invoice" from kim@example\.com: I finished and sent nothing there\.$/)
  end([task('9.000', {}, 'email')], 'x'.repeat(9000))
  assert.ok(h.told[2]!.length < 2000)
  assert.deepEqual([h.said, h.marks], [[], []])
})

test('a task that went on after a restart does not claim that nothing was sent before it', () => {
  const h = hub(), tasks = [task('6.000', { resumed: true }, 'whatsapp')]
  h.ends.ended(tasks, undefined, { tasks, wrote: 'All done.' })
  assert.match(h.told[0]!, /sent nothing there since the restart/)
})

test('a Slack thread, the app, a job, or a task that replied says nothing to the owner when it ends', () => {
  const h = hub()
  for (const t of [task('6.000'), task('6.000', {}, 'mac'), task('6.000', { job: 'abc' }, 'whatsapp'), task('6.000', { scheduled: true }, 'email')]) h.ends.ended([t], undefined, { tasks: [t], wrote: 'x' })
  h.ends.ended([task('6.000', {}, 'whatsapp')])
  assert.deepEqual(h.told, [])
})

test('a turn that says no reply is needed tells the owner nothing', () => {
  const h = hub(), end = (tasks: Task[], wrote: string) => h.ends.ended(tasks, undefined, { tasks, wrote })
  end([task('6.000', {}, 'whatsapp')], 'No reply needed.')
  end([task('6.000', {}, 'email')], 'No reply needed.')
  assert.deepEqual(h.told, [])
  end([task('6.000', {}, 'whatsapp')], 'Friday works.')
  assert.equal(h.told.length, 1)
})

test('cut turns get the failure mark each, and one line per thread', () => {
  const h = hub()
  h.ends.cut([task('6.000'), task('7.000')], 'failed')
  assert.deepEqual(h.marks, ['cut 6.000', 'cut 7.000'])
  assert.equal(h.said.length, 1)
  assert.match(h.said[0]!, /^5\.000 I did not finish this/)
})

test('a cut turn that already replied says the reply may be incomplete', () => {
  const h = hub('2026-12-10T10:00:00Z\tC0TEST1\t8.000\tbot\tC0TEST1:5.000\n')
  h.ends.cut([task('6.000')], 'failed')
  assert.match(h.said[0]!, /The reply above may be incomplete/)
})

test('a stop the owner asked for marks the message and posts nothing more', () => {
  const h = hub()
  h.ends.cut([task('6.000')], 'stopped')
  assert.deepEqual([h.marks, h.said, h.told], [['stopped 6.000'], [], []])
})

test('a cut turn from outside Slack reaches the owner, and a scheduled run says nothing per run', () => {
  const h = hub()
  h.ends.cut([task('6.000', {}, 'whatsapp'), task('', { scheduled: true, job: 'abc' })], 'failed')
  assert.deepEqual([h.marks, h.said], [[], []])
  assert.equal(h.told.length, 1)
  assert.match(h.told[0]!, /^the WhatsApp chat "Sam": I did not finish this/)
})

test('a quiet turn outside Slack names the chat to the owner', () => {
  const h = hub()
  h.ends.quiet([task('6.000', {}, 'whatsapp')], 45 * 60_000, 'whatsapp:x')
  assert.match(h.told[0]!, /the WhatsApp chat "Sam"/)
  assert.doesNotMatch(h.told[0]!, /#ops/)
})

const row = (ts: string, o: Partial<Task> = {}, at = 1000, sent = true) => ({ key: `C0TEST1:${ts}`, at, ...sent && { sent: true as const }, task: task(ts, { content: '', ...o }) })

test('after a restart a turn that was never ended resumes once with a warning, never with its old text', () => {
  const h = hub(), resumed: [string, Task][] = []
  h.ends.restarted([row('6.000')], 2000, { known: () => true, send: (key, t) => { resumed.push([key, t]); return 'sent' } })
  assert.equal(resumed[0]![0], 'C0TEST1:6.000')
  assert.match(resumed[0]![1].content, /^You were cut off by a restart\. Check what already ran before you go on\./)
  assert.deepEqual([resumed[0]![1].resumed, resumed[0]![1].fromOwner, h.marks], [true, false, []])
})

test('a turn that cannot resume says so: cut off twice, too old, no session, or never read', () => {
  const h = hub(), resumed: Task[] = []
  const to = { known: (key: string) => !key.endsWith('8.000'), send: (_k: string, t: Task) => { resumed.push(t); return 'sent' as const } }
  h.ends.restarted([row('6.000', { resumed: true }), row('7.000', {}, -13 * 3600_000), row('8.000'), row('9.000', {}, 1000, false)], 2000, to)
  assert.deepEqual([resumed, h.marks], [[], ['cut 6.000', 'cut 7.000', 'cut 8.000', 'cut 9.000']])
  assert.match(h.said.join('\n'), /restarted while I was working/)
  assert.match(h.said.join('\n'), /restarted before I read it/)
})

test('a job run counts as good when its turn ends and bad when it is cut, but not when the owner stopped it', () => {
  const h = hub(), run = task('', { scheduled: true, job: 'abc' })
  h.ends.ended([run])
  h.ends.cut([run], 'failed')
  h.ends.cut([run], 'stopped')
  assert.deepEqual(h.ran, ['abc true', 'abc false'])
})

test('an asked turn that wrote an answer and posted nothing wakes its session once, then is left alone', () => {
  const h = hub()
  h.ends.ended([task('5.500'), task('6.000')], 'C0TEST1:5.000')
  assert.deepEqual(h.woken.map(([key, t]) => [key, t.origin.ts, t.nudged, t.replayed]), [['C0TEST1:5.000', '6.000', true, true]])
  assert.match(h.woken[0]![1].content, /^Nothing was posted/)
  assert.deepEqual(h.marks, ['seen 5.500'])
  h.ends.ended([h.woken[0]![1]], 'C0TEST1:5.000')
  assert.deepEqual([h.woken.length, h.marks], [1, ['seen 5.500', 'seen 6.000']])
})

test('no wake for a job, a scheduled run, a followed conversation, another app, or a turn already answered', () => {
  const h = hub()
  h.ends.ended([task('', { scheduled: true, job: 'a' }), task('6.000', { asOwner: 'thread' }), task('7.000', { agent: { app: 'A0TEST1' } }), task('8.000', {}, 'whatsapp')], 'k')
  const answered = hub('2026-12-10T10:00:00Z\tC0TEST1\t9.500\tbot\tC0TEST1:5.000\n')
  answered.ends.ended([task('9.000')], 'k')
  assert.deepEqual([h.woken, answered.woken], [[], []])
})

test('work left running after a reply is told in plain words, and the reply is not called incomplete', () => {
  const h = hub('2026-12-10T10:00:00Z\tC0TEST1\t8.000\tbot\tC0TEST1:5.000\n')
  h.ends.cut([task('6.000')], 'left')
  assert.deepEqual([h.marks, h.said], [[], ['5.000 Something I left running for this stopped when my session closed. Ask me if you still need it.']])
  const quiet = hub()
  quiet.ends.cut([task('6.000')], 'left')
  assert.deepEqual(quiet.marks, ['cut 6.000'])
  assert.match(quiet.said[0]!, /I did not finish this: the session closed while work was still running/)
})

test('a turn the safety check stopped is marked seen with no line of its own, and its job run is not good', () => {
  const h = hub()
  h.ends.cut([task('6.000'), task('', { scheduled: true, job: 'abc' })], 'blocked')
  assert.deepEqual([h.marks, h.said, h.told, h.ran], [['seen 6.000'], [], [], ['abc false']])
})

const HALF_HOUR = 30 * 60_000
const KEY = 'C0TEST1:5.000'
const SAM = 'Teammate task (U0TEST1, Sam, not the owner): merge it'
const theirs = (ts: string, o: Partial<Task> = {}, channel?: string) => task(ts, { content: SAM, from: 'U0TEST1', ...o }, channel)

test('a quiet turn for a teammate who may stop it says how, once per thread, and the owner is told', () => {
  const h = hub('', [`U0TEST1 ${KEY}#side-ops`])
  h.ends.quiet([theirs('6.000'), theirs('7.000')], HALF_HOUR, `${KEY}#side-ops`)
  assert.equal(h.noted.length, 1)
  assert.match(h.noted[0]!, /^5\.000 6\.000 I have made no progress on this for 30 minutes.*tag me here with `stop now`/)
  assert.equal(h.told.length, 1)
  assert.match(h.told[0]!, /^#ops: .*30 minutes.*`stop now`/)
  assert.equal(parkable(h.told[0]!), false)
  assert.deepEqual(h.marks, [])
})

test('a teammate who may not stop it is told the owner can, and the owner is told how', () => {
  const h = hub()
  h.ends.quiet([theirs('6.000')], HALF_HOUR, KEY)
  assert.doesNotMatch(h.noted[0]!, /stop now/)
  assert.match(h.noted[0]!, /may be stuck\. I have told the owner, who can stop it\./)
  assert.match(h.told[0]!, /tag me there with `stop now`/)
})

test('another agent is never told how to stop a turn, even when its person may', () => {
  const h = hub('', [`U0TEST1 ${KEY}`])
  h.ends.quiet([theirs('6.000', { agent: { app: 'A0TEST1' } })], HALF_HOUR, KEY)
  assert.equal(h.noted.length, 1)
  assert.doesNotMatch(h.noted[0]!, /stop now/)
})

test('one asker who may not stop it is enough to leave stop now out', () => {
  const h = hub('', [`U0TEST1 ${KEY}`])
  h.ends.quiet([theirs('6.000'), task('7.000', { from: 'U0TEST2', content: 'Teammate task (U0TEST2, Kim, not the owner): x' })], HALF_HOUR, KEY)
  assert.doesNotMatch(h.noted[0]!, /stop now/)
})

test('who asked comes from the sender id, never from the words of the request', () => {
  const h = hub('', [`U0TEST1 ${KEY}`])
  h.ends.quiet([task('6.000', { from: 'U0TEST2', content: SAM })], HALF_HOUR, KEY)
  assert.doesNotMatch(h.noted[0]!, /stop now/)
})

test('a turn saved before the sender id was kept still offers the stop to its starter', () => {
  const h = hub('', [`U0TEST1 ${KEY}`])
  h.ends.quiet([task('6.000', { content: SAM })], HALF_HOUR, KEY)
  assert.match(h.noted[0]!, /tag me here with `stop now`/)
})

test('a quiet turn for the owner is said in its thread only', () => {
  const h = hub()
  h.ends.quiet([task('6.000', { fromOwner: true, content: 'Task from Alex: merge it' })], 2 * 60 * 60_000, KEY)
  assert.match(h.noted[0]!, /for 2 hours.*tag me here with `stop now`/)
  assert.deepEqual(h.told, [])
})

test('with the owner and a teammate in one thread, the line answers the teammate', () => {
  const h = hub()
  h.ends.quiet([task('6.000', { fromOwner: true, asOwner: 'chat', content: 'x' }), theirs('7.000')], HALF_HOUR, KEY)
  assert.match(h.noted[0]!, /^5\.000 7\.000 /)
  assert.equal(h.told.length, 1)
})

test('a quiet note never goes to a chat, a mail, a text or a GitHub thread', () => {
  for (const channel of ['whatsapp', 'email', 'sms', 'github']) {
    const h = hub()
    h.ends.quiet([theirs('6.000', {}, channel)], HALF_HOUR, `x:${channel}`)
    assert.deepEqual(h.noted, [], channel)
    assert.match(h.told[0]!, /`kage top`.*press x/, channel)
  }
})

test('a quiet run with no thread to speak in reaches the owner only', () => {
  const h = hub()
  h.ends.quiet([task('6.000', { scheduled: true, job: 'a1' })], HALF_HOUR, KEY)
  assert.deepEqual(h.noted, [])
  assert.equal(h.told.length, 1)
  assert.deepEqual(h.ran, [])
})

test('a reminder that a restart cut runs once more with the warning, and a second cut is told to the owner', () => {
  const h = hub(), sent: Task[] = []
  const cut = (o: Partial<Task> = {}) => ({ key: 'C0TEST1:5.000', at: 1000, sent: true as const, task: task('', { scheduled: true, job: 'abc', once: true, ...o }) })
  const to = { known: () => true, send: (_k: string, t: Task) => { sent.push(t); return 'sent' as const } }
  h.ends.restarted([cut()], 2000, to)
  assert.deepEqual([sent.length, sent[0]!.resumed, h.told], [1, true, []])
  assert.match(sent[0]!.content, /^You were cut off by a restart/)
  h.ends.restarted([cut({ resumed: true })], 2000, to)
  assert.equal(sent.length, 1)
  assert.match(h.told[0]!, /abc.*#ops.*cut off/)
  assert.deepEqual(h.ran, ['abc false'])
})

test('a reminder whose run failed is told to the owner too, and one the owner stopped is not', () => {
  const h = hub(), once = task('', { scheduled: true, job: 'abc', once: true })
  h.ends.cut([once], 'stopped')
  assert.deepEqual(h.told, [])
  h.ends.cut([once], 'failed')
  assert.equal(h.told.length, 1)
  assert.match(h.told[0]!, /abc.*#ops/)
})

test('after a crash an app chat and a job run carry on, and one that cannot is told to the owner', () => {
  const h = hub(), sent: string[] = []
  const app = (thread_ts: string) => task('', { fromOwner: true, content: '', meta: { channel: 'mac', thread_ts, place: `chat ${thread_ts}`, permalink: '' }, origin: { channel: 'mac', ts: '' } })
  const job = task('', { scheduled: true, job: 'j1' })
  h.ends.restarted([
    { key: 'mac:m1', at: 1000, sent: true, task: app('m1') }, { key: 'mac:m2', at: 1000, task: app('m2') }, { key: 'C0TEST1:5.000', at: 1000, sent: true, task: job },
  ], 2000, { known: () => true, send: key => { sent.push(key); return 'sent' } })
  assert.deepEqual(sent, ['mac:m1', 'C0TEST1:5.000'])
  assert.equal(h.told.length, 1)
  assert.match(h.told[0]!, /^chat m2: .*restarted before I read it/)
  assert.deepEqual(h.ran, [])
})

test('a hand-over result the chat said nothing about goes to the owner alone, never into the chat', () => {
  const h = hub()
  const back = (text: string, channel?: string) => task('', { scheduled: true, handover: { id: 'h1', name: 'fude', back: text } }, channel)
  h.ends.ended([], undefined, undefined, [back('drafted two replies <!channel> <@U0TEST1>'), back('for a chat', 'whatsapp')])
  assert.deepEqual(h.said, [])
  assert.deepEqual(h.told, ['The fude kagelet finished for #ops:\ndrafted two replies channel U0TEST1', 'The fude kagelet finished for the WhatsApp chat "Sam":\nfor a chat'])
  h.ends.ended([], undefined, undefined, [back('key AKIAABCDEFGHIJKLMNOP')])
  assert.doesNotMatch(h.told[2]!, /AKIA/)
})

test('a silent turn after the owner got the draft in private sends nothing more', () => {
  const h = hub()
  h.ends.ended([], undefined, undefined, [task('', { scheduled: true, handover: { id: 'h1', name: 'fude', back: 'Draft check: x\ndraft', noticed: true } })])
  assert.deepEqual([...h.told, ...h.said], [])
})

test('a task the usage limit cut a second time tells the person it stopped, and a one-time job tells the owner', () => {
  const h = hub()
  h.ends.cut([task('6.000')], 'limit')
  h.ends.cut([task('', { scheduled: true, job: 'abc', once: true })], 'limit')
  assert.match(h.said[0]!, /^5\.000 I did not finish this: the usage limit cut its second run, so I will not run it again\. Ask me to check what already ran\.$/)
  assert.deepEqual([h.marks, h.ran], [['cut 6.000'], ['abc false']])
  assert.match(h.told[0]!, /abc.*#ops.*cut off/)
})

test('an app chat the usage limit stopped is told to the owner', () => {
  const h = hub()
  h.ends.cut([task('', { meta: { channel: 'mac', thread_ts: 'm1', place: 'chat m1', permalink: '' }, origin: { channel: 'mac', ts: '' } })], 'limit')
  assert.match(h.told[0]!, /^chat m1: I did not finish this: the usage limit/)
})

test('a resumed turn is told what was posted and which steps are done or unknown', () => {
  const h = hub(), resumed: Task[] = []
  h.ends.restarted([row('6.000', { since: 900, reached: 'tools' })], 2000, { known: () => true, send: (_k, t) => { resumed.push(t); return 'sent' }, note: (key, t, since) => `\n${key} ${t.origin.ts} ${since}` })
  assert.match(resumed[0]!.content, /^You were cut off by a restart\.[\s\S]*\nC0TEST1:6\.000 6\.000 900$/)
})

test('a failed turn that had already run tools asks to check what ran, not to send it again', () => {
  const h = hub()
  const app = task('', { reached: 'tools', meta: { channel: 'mac', thread_ts: 'm1', place: 'chat m1', permalink: '' }, origin: { channel: 'mac', ts: '' } })
  h.ends.cut([app], 'failed')
  h.ends.cut([task('6.000', { resumed: true })], 'failed')
  for (const line of [h.told[0]!, h.said[0]!]) {
    assert.match(line, /did not finish this: .*Ask me to check what already ran\./)
    assert.doesNotMatch(line, /send it again/i)
  }
})

test('what a silent run wrote has a private value hidden before it is cut', () => {
  const value = 'one value to keep hidden', h = hub('', [], s => s.replaceAll(value, '[secret]')), tasks = [task('6.000', {}, 'whatsapp')]
  h.ends.ended(tasks, undefined, { tasks, wrote: `${'x'.repeat(1490)} ${value}` })
  assert.equal(h.told.length, 1)
  assert.doesNotMatch(h.told[0]!, /one va/)
})
