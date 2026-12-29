import { test } from 'node:test'
import { BRIEF } from '../../core/tests/sample-brief.ts'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { sessionTools } from '../kage-tools.ts'
import { openLedgers } from '../ledger.ts'
import type { Task } from '../../core/task.ts'

const LONG = Array.from({ length: 90 }, (_, i) => `word${i}`).join(' ')

function setup(on = true, ownerChannel: 'slack' | 'app' = 'slack') {
  const posts: string[] = [], kept: (string | undefined)[][] = [], turn: Task[] = []
  const slack = { chat: { postMessage: async (a: { channel: string; text: string }) => { posts.push(a.text); return { ts: `9.${posts.length}` } }, update: async () => ({}), delete: async () => ({}) }, reactions: { add: async () => ({}), remove: async () => ({}) } }, changed: string[] = []
  const t = sessionTools({
    title: 'Kage', owner: () => 'UOWNER001', bot: slack as never, user: slack as never, botDm: () => 'DBOT', dir: mkdtempSync(`${tmpdir()}/owner-reply-`), ledgers: openLedgers(mkdtempSync(`${tmpdir()}/owner-reply-`)),
    send: () => true, memory: { own: '/own', owner: '/owner' }, handedOnly: () => false, turn: () => turn, ownerChannel: () => ownerChannel,
    calm: { on: () => on, keep: (from, text, about) => !!kept.push([from, text, about]), more: n => `line ${n ?? 'all'}` }, waSelf: () => '15550001@c.us', onChange: (channel, ts) => void changed.push(`${channel} ${ts}`),
  })
  const arrive = (o: Partial<Task> & { channel?: string }) => {
    const channel = o.channel ?? 'DBOT', m = { type: 'task', content: 'Task from Sam: hi', fromOwner: true, meta: { channel, thread_ts: '5.5', place: 'DM' }, origin: { channel, ts: '5.5' }, ...o } as Task
    turn.splice(0, turn.length, m)
    t.onTask(m)
  }
  const reply = (a: Record<string, unknown>) => t.tools.find(x => x.name === 'reply')!.run({ channel: 'DBOT', thread_ts: '5.5', ...a })
  const call = (name: string, a: Record<string, unknown>) => t.tools.find(x => x.name === name)!.run(a)
  return { t, changed, call, posts, kept, arrive, reply }
}

test('news from a repeating job waits for the roundup with its label', async () => {
  const s = setup()
  s.arrive({ scheduled: true, job: 'ab12' })
  await s.reply({ text: 'All good, 0 errors.', about: 'all_fine' })
  await s.reply({ text: 'Two releases went out.', about: 'news' })
  assert.deepEqual({ posts: s.posts, kept: s.kept }, { posts: [], kept: [['job ab12', 'All good, 0 errors.', 'all_fine'], ['job ab12', 'Two releases went out.', 'news']] })
})

test('a repeating job that does not say what its post is about is asked, and nothing is posted or held', async () => {
  const s = setup()
  s.arrive({ scheduled: true, job: 'ab12' })
  for (const about of [undefined, 'urgent']) {
    const r = await s.reply({ text: 'Checkout is down. I phoned the owner.', about })
    assert.equal(r.isError, true)
    assert.match(r.text, /customers_hurt.*needs_owner.*news.*all_fine/s)
  }
  assert.deepEqual([s.posts, s.kept], [[], []])
})

test('hurt customers, a step for the owner and a post they asked for go out at once', async () => {
  const s = setup()
  s.arrive({ scheduled: true, job: 'ab12' })
  const texts = { customers_hurt: 'Calls fail now.', needs_owner: 'Top up the account.', asked_for: 'Today\'s term: barge-in.' }
  for (const [about, text] of Object.entries(texts)) await s.reply({ text, about })
  assert.deepEqual({ posts: s.posts, kept: s.kept }, { posts: Object.values(texts), kept: [] })
})

test('a question that waits on the owner posts at once', async () => {
  const s = setup()
  s.arrive({ scheduled: true, job: 'ab12' })
  await s.reply({ text: 'Release the old number?', waiting: 'Release the old number?', waiting_on: 'owner', brief: BRIEF })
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
  await s.reply({ text: 'Learned: nothing new.', about: 'all_fine' })
  assert.deepEqual({ posts: s.posts, kept: s.kept }, { posts: [], kept: [['nightly review', 'Learned: nothing new.', 'all_fine']] })
})

test('a private note from a job in another chat waits for the roundup, also when the owner reads in the app', async () => {
  for (const ownerChannel of ['slack', 'app'] as const) {
    const s = setup(true, ownerChannel)
    s.arrive({ scheduled: true, job: 'ab12', channel: 'C1' })
    await s.reply({ channel: 'C1', private: true, text: 'My check failed. I try again in 15 minutes.', about: 'news' })
    assert.deepEqual({ posts: s.posts, kept: s.kept.length }, { posts: [], kept: 1 })
  }
})

test('a handover from another agent is not held as news', async () => {
  const s = setup()
  s.arrive({ scheduled: true, handover: { id: 'h1', name: 'helper' } } as Partial<Task>)
  await s.reply({ text: 'The draft is done.' })
  assert.equal(s.posts.length, 1)
})

test('the owner asks for more about a roundup line and the session can read it, a teammate cannot', async () => {
  const s = setup()
  s.arrive({})
  assert.equal((await s.call('last_roundup', { channel: 'DBOT', thread_ts: '5.5', line: 2 })).text, 'line 2')
  assert.equal((await s.call('last_roundup', { channel: 'DBOT', thread_ts: '5.5' })).text, 'line all')
  s.arrive({ channel: 'C1' })
  assert.equal((await s.call('last_roundup', { channel: 'C1', thread_ts: '5.5', line: 2 })).isError, true, 'never in a thread other people read')
  const mate = setup()
  mate.arrive({ fromOwner: false, channel: 'C1' })
  assert.equal((await mate.call('last_roundup', { channel: 'C1', thread_ts: '5.5' })).isError, true)
})

test('with the setting on all, the tools and the reply fields are the old ones', () => {
  const tools = (on: boolean) => { const { tools } = setup(on).t; return { names: tools.map(t => t.name), fields: Object.keys(tools.find(t => t.name === 'reply')!.shape) } }
  assert.deepEqual([tools(false).names.includes('last_roundup'), tools(false).fields.some(f => f === 'about' || f === 'detail')], [false, false])
  assert.deepEqual([tools(true).names.includes('last_roundup'), tools(true).fields.filter(f => f === 'about' || f === 'detail')], [true, ['about', 'detail']])
})

test('a message the session edits or deletes is reported, so its progress line stops', async () => {
  const s = setup()
  s.arrive({})
  await s.reply({ text: 'On it: find the bug.', mark: 'ack' })
  await s.call('edit_message', { channel: 'DBOT', ts: '9.1', text: 'Done.' })
  await s.call('delete_message', { channel: 'DBOT', ts: '9.1' })
  assert.deepEqual(s.changed, ['DBOT 9.1', 'DBOT 9.1'])
})

test('the roundup is read in the app and in the owner\'s own WhatsApp chat, never in a group or another person\'s chat', async () => {
  const read = async (channel: string, thread_ts: string) => {
    const s = setup()
    s.arrive({ channel, meta: { channel, thread_ts, place: 'x', permalink: '' }, origin: { channel, ts: thread_ts } })
    return !(await s.call('last_roundup', { channel, thread_ts, line: 1 })).isError
  }
  assert.deepEqual([await read('mac', 'm1'), await read('whatsapp', '15550001@c.us'), await read('whatsapp', '1203@g.us'), await read('whatsapp', '15550002@c.us')], [true, true, false, false])
})
