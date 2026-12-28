import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { sessionTools } from '../kage-tools.ts'
import { openLedgers } from '../ledger.ts'
import type { Task } from '../../core/task.ts'

const LONG = Array.from({ length: 90 }, (_, i) => `word${i}`).join(' ')

function setup(on = true, ownerChannel: 'slack' | 'app' = 'slack') {
  const posts: string[] = [], kept: string[][] = [], turn: Task[] = []
  const slack = { chat: { postMessage: async (a: { channel: string; text: string }) => { posts.push(a.text); return { ts: `9.${posts.length}` } } }, reactions: { add: async () => ({}), remove: async () => ({}) } }
  const t = sessionTools({
    title: 'Kage', owner: () => 'UOWNER001', bot: slack as never, user: slack as never, botDm: () => 'DBOT', dir: mkdtempSync(`${tmpdir()}/owner-reply-`), ledgers: openLedgers(mkdtempSync(`${tmpdir()}/owner-reply-`)),
    send: () => true, memory: { own: '/own', owner: '/owner' }, handedOnly: () => false, turn: () => turn, ownerChannel: () => ownerChannel,
    calm: { on: () => on, keep: (from, text) => !!kept.push([from, text]) },
  })
  const arrive = (o: Partial<Task> & { channel?: string }) => {
    const channel = o.channel ?? 'DBOT', m = { type: 'task', content: 'Task from Sam: hi', fromOwner: true, meta: { channel, thread_ts: '5.5', place: 'DM' }, origin: { channel, ts: '5.5' }, ...o } as Task
    turn.splice(0, turn.length, m)
    t.onTask(m)
  }
  const reply = (a: Record<string, unknown>) => t.tools.find(x => x.name === 'reply')!.run({ channel: 'DBOT', thread_ts: '5.5', ...a })
  return { posts, kept, arrive, reply }
}

test('news from a repeating job waits for the roundup, and the session is told how to alert', async () => {
  const s = setup()
  s.arrive({ scheduled: true, job: 'ab12' })
  const r = await s.reply({ text: 'All good, 0 errors.' })
  assert.deepEqual({ posts: s.posts, kept: s.kept, error: r.isError }, { posts: [], kept: [['job ab12', 'All good, 0 errors.']], error: undefined })
  assert.match(r.text, /alert/)
})

test('a job that says why the owner must see it now posts at once', async () => {
  const s = setup()
  s.arrive({ scheduled: true, job: 'ab12' })
  await s.reply({ text: 'Voice credits ran out. Top up the account.', alert: 'the owner must top up' })
  assert.deepEqual({ posts: s.posts, kept: s.kept }, { posts: ['Voice credits ran out. Top up the account.'], kept: [] })
})

test('a question that waits on the owner posts at once', async () => {
  const s = setup()
  s.arrive({ scheduled: true, job: 'ab12' })
  await s.reply({ text: 'Release the old number?', waiting: 'Release the old number?', waiting_on: 'owner' })
  assert.equal(s.posts.length, 1)
})

test('a one-time reminder the owner set posts at once', async () => {
  const s = setup()
  s.arrive({ scheduled: true, job: 'ab12', once: true })
  await s.reply({ text: 'Reminder: send the report.' })
  assert.equal(s.posts.length, 1)
})

test('a job that posts in a channel is not held', async () => {
  const s = setup()
  s.arrive({ scheduled: true, job: 'ab12', channel: 'C1' })
  await s.reply({ channel: 'C1', text: 'Daily numbers.' })
  assert.equal(s.posts.length, 1)
})

test('a long answer in the owner DM is sent back to be cut, and goes when the owner asked for the detail', async () => {
  const s = setup()
  s.arrive({})
  const r = await s.reply({ text: LONG })
  assert.equal(r.isError, true)
  assert.match(r.text, /90 words/)
  await s.reply({ text: LONG, detail: true })
  assert.equal(s.posts.length, 1)
})

test('code and links do not count as words', async () => {
  const s = setup()
  s.arrive({})
  await s.reply({ text: `Run this:\n\`\`\`\n${LONG.replaceAll(' ', '\n')}\n\`\`\`` })
  assert.equal(s.posts.length, 1)
})

test('with the setting on all, a job posts and a long answer goes as before', async () => {
  const s = setup(false)
  s.arrive({ scheduled: true, job: 'ab12' })
  await s.reply({ text: LONG })
  assert.deepEqual({ posts: s.posts.length, kept: s.kept }, { posts: 1, kept: [] })
})

test('the nightly memory review waits for the roundup too, though no job runs it', async () => {
  const s = setup()
  s.arrive({ scheduled: true })
  await s.reply({ text: 'Learned: nothing new.' })
  assert.deepEqual({ posts: s.posts, kept: s.kept }, { posts: [], kept: [['nightly review', 'Learned: nothing new.']] })
})

test('a private note from a job in another chat waits for the roundup, also when the owner reads in the app', async () => {
  for (const ownerChannel of ['slack', 'app'] as const) {
    const s = setup(true, ownerChannel)
    s.arrive({ scheduled: true, job: 'ab12', channel: 'C1' })
    await s.reply({ channel: 'C1', private: true, text: 'My check failed. I try again in 15 minutes.' })
    assert.deepEqual({ posts: s.posts, kept: s.kept.length }, { posts: [], kept: 1 })
  }
})

test('a handover from another agent is not held as news', async () => {
  const s = setup()
  s.arrive({ scheduled: true, handover: { id: 'h1', name: 'helper' } } as Partial<Task>)
  await s.reply({ text: 'The draft is done.' })
  assert.equal(s.posts.length, 1)
})
