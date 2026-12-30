import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { sessionTools } from '../kage-tools.ts'
import { openLedgers } from '../ledger.ts'
import { hubFiles } from '../config-files.ts'
import type { Task } from '../../core/task.ts'

const slack = { chat: {}, reactions: { add: async () => ({}), remove: async () => ({}) } }
function setup(more: Record<string, unknown> = {}) {
  const dir = mkdtempSync(`${tmpdir()}/thoughts-`), turn: Task[] = [], ledgers = openLedgers(dir)
  const t = sessionTools({ title: 'Kage', owner: () => 'UOWNER001', bot: slack as never, user: slack as never, botDm: () => 'DBOT', dir, ledgers, send: () => true, memory: { own: '/own', owner: '/owner' }, handedOnly: () => false, turn: () => turn, waSelf: () => '15550001@c.us', ...more })
  const thought = async (a: Record<string, unknown>, from: { channel?: string; thread_ts?: string } & Partial<Task> = {}) => {
    const { channel = 'DBOT', thread_ts = '5.5', ...rest } = from
    const m = { type: 'task', content: 'Task from Sam: hi', fromOwner: true, meta: { channel, thread_ts, place: 'DM' }, origin: { channel, ts: thread_ts }, ...rest } as Task
    turn.splice(0, turn.length, m)
    t.onTask(m)
    return t.tools.find(x => x.name === 'thought')!.run({ channel, thread_ts, ...a })
  }
  const typed = (more: Partial<Task> = {}) => ({ type: 'task', content: 'Task from Sam: hi', fromOwner: true, meta: { channel: 'DBOT', thread_ts: '5.5', place: 'DM' }, origin: { channel: 'DBOT', ts: '5.5' }, ...more }) as Task
  const inTurn = async (open: Task[], a: Record<string, unknown>, before: Task[] = []) => {
    for (const m of [...before, ...open]) t.onTask(m)
    turn.splice(0, turn.length, ...open)
    return t.tools.find(x => x.name === 'thought')!.run({ channel: 'DBOT', thread_ts: '5.5', ...a })
  }
  return { t, dir, ledgers, thought, typed, inTurn }
}

test('a thought dropped in one private chat is found from another, and ticked off', async () => {
  const s = setup()
  assert.equal((await s.thought({ action: 'keep', text: 'paint the hall green' })).isError, undefined)
  const found = await s.thought({ action: 'find', text: 'hall' }, { channel: 'mac', thread_ts: 'm1' })
  assert.match(found.text, /paint the hall green/)
  const id = /\b[0-9a-f]{8}\b/.exec(found.text)![0]
  await s.thought({ action: 'done', id })
  assert.doesNotMatch((await s.thought({ action: 'find', text: 'hall' })).text, /paint the hall green/)
})

test('nobody else, and no shared place, can save, read or tick off a thought', async () => {
  const s = setup()
  await s.thought({ action: 'keep', text: 'paint the hall green' })
  for (const from of [{ fromOwner: false }, { channel: 'C1' }, { channel: 'whatsapp', thread_ts: '1203@g.us' }, { channel: 'voice', thread_ts: 'v1' }, { channel: 'C1', fromOwner: false }, { scheduled: true }, { scheduled: true, job: 'j1' }, { agent: { app: 'A1' } }] as (Partial<Task> & { channel?: string })[]) {
    for (const a of [{ action: 'keep', text: 'x' }, { action: 'find' }, { action: 'done', id: 'x' }]) {
      const r = await s.thought(a, from)
      assert.equal(r.isError, true, JSON.stringify({ from, a }))
      assert.doesNotMatch(r.text, /hall/)
    }
  }
  assert.equal((await s.thought({ action: 'find' }, { channel: 'whatsapp', thread_ts: '15550001@c.us' })).isError, undefined, "the owner's own WhatsApp chat is private")
})

test('a day and a kind survive the trip', async () => {
  const s = setup()
  await s.thought({ action: 'keep', text: 'renew the passport', kind: 'todo', day: '2027-03-14' })
  assert.match((await s.thought({ action: 'find', text: 'passport' })).text, /todo for 2027-03-14: renew the passport/)
})

test('a job that shares the turn never costs the owner a thought, and never gets to read one', async () => {
  const s = setup(), mine = s.typed(), jobs: Partial<Task>[] = [{ scheduled: true, job: 'j1' }, { fromOwner: false, scheduled: true, need: { name: 'k', id: 'n1' } }]
  for (const job of jobs) for (const open of [[mine, s.typed(job)], [s.typed(job), mine]]) {
    assert.equal((await s.inTurn(open, { action: 'keep', text: 'paint the hall green' })).text, 'Saved. Tell the owner "Saved." and nothing else.')
    const read = await s.inTurn(open, { action: 'find', text: 'hall' })
    assert.equal(read.isError, true)
    assert.match(read.text, /ask again/)
    assert.doesNotMatch(read.text, /green/)
  }
  assert.equal((await s.inTurn([mine, mine], { action: 'find', text: 'hall' })).isError, undefined)
})

test('a job that wakes with no open message reaches no thought, even after the owner wrote', async () => {
  const s = setup(), mine = s.typed(), job = s.typed({ scheduled: true, job: 'j1' })
  await s.inTurn([mine], { action: 'keep', text: 'paint the hall green' })
  for (const action of ['find', 'keep', 'done']) assert.equal((await s.inTurn([], { action, text: 'hall' }, [job, mine])).isError, true, action)
})

test('a kagelet and the nightly dream have no thought tool', () => {
  for (const more of [{ kagelet: 'posts' }, { dreaming: 'posts' }, { dreamLessons: () => '' }]) assert.equal(setup(more).t.tools.some(x => x.name === 'thought'), false)
})

test('an unknown id is an error, not a silent yes', async () => {
  assert.equal((await setup().thought({ action: 'done', id: 'deadbeef' })).isError, true)
})

test('a tag on GitHub reaches no thought, though it lands in the private chat as the owner\'s task', async () => {
  const s = setup(), mine = s.typed(), tag = s.typed({ relayed: 'github' })
  await s.inTurn([mine], { action: 'keep', text: 'paint the hall green' })
  for (const a of [{ action: 'find', text: 'hall' }, { action: 'keep', text: 'x' }, { action: 'done', id: 'x' }]) {
    const r = await s.inTurn([tag], a)
    assert.equal(r.isError, true, a.action)
    assert.doesNotMatch(r.text, /hall|green/)
  }
  for (const open of [[mine, tag], [tag, mine]]) {
    assert.equal((await s.inTurn(open, { action: 'keep', text: 'call the plumber' })).isError, undefined)
    assert.match((await s.inTurn(open, { action: 'find', text: 'hall' })).text, /ask again/)
  }
})

test('words the owner wrote in a WhatsApp group are not saved by naming the private chat', async () => {
  const s = setup(), group = s.typed({ meta: { channel: 'whatsapp', thread_ts: '1203@g.us', place: 'group', permalink: '' } })
  assert.equal((await s.inTurn([group], { action: 'keep', text: 'x', channel: 'whatsapp', thread_ts: '15550001@c.us' })).isError, true)
})

test('words the owner wrote in one place are not saved by naming another private chat', async () => {
  const s = setup(), channel = s.typed({ meta: { channel: 'C1', thread_ts: '5.5', place: '#ops', permalink: '' } })
  assert.equal((await s.inTurn([channel], { action: 'keep', text: 'x' })).isError, true)
})

test('a thought that did not reach the disk is never called saved', async () => {
  const s = setup()
  const db = new DatabaseSync(hubFiles(s.dir).db)
  db.exec("create trigger full before insert on ledger begin select raise(abort, 'disk full'); end")
  db.close()
  const r = await s.thought({ action: 'keep', text: 'paint the hall green' })
  assert.equal(r.isError, true)
  assert.match(r.text, /not saved/)
})

test('the same task run again after a restart saves its thought once', async () => {
  const s = setup()
  for (const _ of [1, 2]) assert.equal((await s.thought({ action: 'keep', text: 'paint the hall green' })).isError, undefined)
  assert.equal((await s.thought({ action: 'find', text: 'hall' })).text.split('\n').length, 1)
  await s.thought({ action: 'keep', text: 'paint the hall green', kind: 'todo', day: '2027-03-14' })
  assert.equal((await s.thought({ action: 'find', text: 'hall' })).text.split('\n').length, 2, 'the same words for a day are a new thought')
})

test('a secret and a wrong day are refused by the tool, not only by the rule behind it', async () => {
  const s = setup()
  for (const a of [{ text: `key ${'AKIA'}ABCDEFGHIJKLMNOP` }, { text: 'renew the passport', day: 'soon' }]) assert.match((await s.thought({ action: 'keep', ...a })).text, /not saved/)
  assert.equal((await s.thought({ action: 'find' })).text, 'Nothing saved yet.')
})
