import { describe, test } from 'node:test'
import { BRIEF } from '../../core/tests/sample-brief.ts'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { WebClient } from '@slack/web-api'
import { answeredAsk, openWaiting, waitingRows } from '../../core/ledgers.ts'
import type { Task } from '../../core/task.ts'
import { openLedgers } from '../ledger.ts'
import { sessionTools } from '../kage-tools.ts'
import { openStore } from '../store.ts'
import { threadMeta } from '../thread-meta.ts'

const BOT_DM = 'DBOT'

function session(dir = mkdtempSync(join(tmpdir(), 'kage-app-ask-')), ownerChannel?: string) {
  const ledgers = openLedgers(dir)
  const turn: Task[] = []
  const posts: string[] = []
  const bot = new WebClient()
  bot.chat.postMessage = async a => { posts.push(a.channel); return { ok: true, ts: `9.${posts.length}` } }
  const tools = sessionTools({ handedOnly: () => false,
    ...ownerChannel && { ownerChannel: () => ownerChannel },
    title: 'Kage', owner: () => 'UOWNER001', botDm: () => BOT_DM, dir, ledgers,
    bot, user: new WebClient(), send: () => true, memory: { own: '/own', owner: '/owner' }, turn: () => turn,
  })
  const typed = (chat: string): Task => ({
    type: 'task', content: 'From the owner, typed in the Kage app: hi', fromOwner: true,
    meta: { channel: 'mac', thread_ts: chat, place: 'Fix the build', permalink: '' },
    origin: { channel: 'mac', ts: '' },
  })
  const say = (chat: string) => {
    const task = typed(chat)
    const answered = answeredAsk(task, ledgers.text('waiting'), BOT_DM)
    if (answered) ledgers.add('waiting', ['answered', answered, '', ''])
    turn.splice(0, turn.length, task)
    tools.onTask(task)
  }
  const turnOnly = (chat: string) => {
    turn.splice(0, turn.length, typed(chat))
    tools.onTask(typed(chat))
  }
  const slackSays = (channel: string, thread_ts: string) => {
    const task: Task = { ...typed('unused'), meta: { channel, thread_ts, place: '#ops', permalink: '' }, origin: { channel, ts: '1.000001' } }
    const answered = answeredAsk(task, ledgers.text('waiting'), BOT_DM)
    if (answered) ledgers.add('waiting', ['answered', answered, '', ''])
    turn.splice(0, turn.length, task)
    tools.onTask(task)
  }
  const askInDm = (question: string) => reply({ channel: BOT_DM, thread_ts: '', private: true, text: question, waiting: question, waiting_on: 'owner', brief: BRIEF })
  const reply = (args: Record<string, unknown>) => tools.tools.find(t => t.name === 'reply')!.run(args)
  const ask = (chat: string, question: string, more: Record<string, unknown> = {}) =>
    reply({ channel: 'mac', thread_ts: chat, text: question, waiting: question, waiting_on: 'owner', brief: BRIEF, ...more })
  const cards = () => waitingRows(ledgers.text('waiting'), () => 'Fix the build')
    .map(({ thread, what, options: offered }) => ({ thread, what, ...offered && { options: offered } }))
  return { dir, ledgers, say, reply, ask, cards, posts, slackSays, askInDm, turnOnly, instructions: tools.instructions }
}

describe('a question Kage asks in an app chat', () => {
  test('the session is told to mark it, since a question in plain words makes no card', () => {
    assert.match(session().instructions, /channel "mac".*set waiting, and waiting_on "owner"/)
  })

  test('without a brief it is refused and leaves no card, and with one the card carries it', async () => {
    const s = session()
    s.say('m1')
    const bare = await s.ask('m1', 'Ship it?', { brief: undefined })
    assert.equal(bare.isError, true)
    assert.match(bare.text, /about, now and pick/)
    assert.deepEqual(s.cards(), [])
    await s.ask('m1', 'Ship it?')
    assert.deepEqual(openWaiting(s.ledgers.text('waiting'))[0]!.brief, BRIEF)
  })

  test('a teammate in a thread is asked with no brief, since it never reaches the owner\'s list', async () => {
    const s = session()
    s.slackSays('C1', '5.5')
    const r = await s.reply({ channel: 'C1', thread_ts: '5.5', text: 'Can you run it?', waiting: 'Run it', waiting_on: 'UTEAM0001' })
    assert.doesNotMatch(r.text, /brief/)
  })

  test('waits on the owner with its words and answers', async () => {
    const s = session()
    s.say('m1')
    await s.ask('m1', 'Which branch?', { options: ['Use main', 'Use staging'] })
    assert.deepEqual(s.cards(), [{ thread: 'mac:m1', what: 'Which branch?', options: ['Use main', 'Use staging'] }])
  })

  test('a reply with no wait on the owner makes no card', async () => {
    const s = session()
    s.say('m1')
    await s.reply({ channel: 'mac', thread_ts: 'm1', text: 'Fixed. Anything else?' })
    await s.reply({ channel: 'mac', thread_ts: 'm1', text: 'Which one?', mark: 'question' })
    await s.reply({ channel: 'mac', thread_ts: 'm1', text: 'Sam checks it', waiting: 'Sam tests', waiting_on: 'UTEAM0001' })
    assert.deepEqual(s.cards(), [])
  })

  test('the owner typing in that chat clears it, and typing elsewhere does not', async () => {
    const s = session()
    s.say('m1')
    await s.ask('m1', 'Which branch?')
    s.say('m2')
    assert.equal(s.cards().length, 1)
    s.say('m1')
    assert.deepEqual(s.cards(), [])
  })

  test('a private reply from the main chat waits on the DM with Kage, and typing there clears it', async () => {
    const s = session()
    s.say('dm')
    await s.reply({ channel: BOT_DM, thread_ts: '1.000001', private: true, text: 'Merge it?', waiting: 'Merge it?', waiting_on: 'owner', brief: BRIEF })
    assert.deepEqual(s.cards(), [{ thread: `${BOT_DM}:`, what: 'Merge it?' }])
    s.say('dm')
    assert.deepEqual(s.cards(), [])
  })

  test('survives a hub restart', async () => {
    const before = session()
    before.say('m1')
    await before.ask('m1', 'Which branch?')
    assert.deepEqual(session(before.dir).cards(), [{ thread: 'mac:m1', what: 'Which branch?' }])
  })

  test('a second question replaces the first, so the chat has one card', async () => {
    const s = session()
    s.say('m1')
    await s.ask('m1', 'Which branch?')
    await s.ask('m1', 'which branch?')
    assert.equal(s.ledgers.text('waiting').split('\n').filter(l => l.includes('\topen\t')).length, 1)
    await s.ask('m1', 'Deploy it too?')
    assert.deepEqual(s.cards(), [{ thread: 'mac:m1', what: 'Deploy it too?' }])
  })

  test('a question from the Slack DM stays when the main app chat asks its own', async () => {
    const s = session()
    s.slackSays(BOT_DM, '')
    await s.askInDm('Pay the invoice?')
    s.turnOnly('dm')
    await s.ask('dm', 'Which branch?')
    await s.ask('dm', 'Deploy it too?')
    assert.deepEqual(s.cards().map(c => c.what).sort(), ['Deploy it too?', 'Pay the invoice?'])
  })

  test('an app chat asks again after the owner answered, the main chat too', async () => {
    for (const chat of ['m1', 'dm']) {
      const s = session()
      s.say(chat)
      await s.ask(chat, 'Which branch?')
      s.say(chat)
      await s.ask(chat, 'And the tag?')
      assert.deepEqual(s.cards().map(c => c.what), ['And the tag?'])
    }
  })

  test('the Slack DM still asks once a day, and an app question answered there does not count', async () => {
    const s = session()
    s.say('dm')
    await s.ask('dm', 'Which branch?')
    s.say('dm')
    s.slackSays(BOT_DM, '')
    const first = await s.askInDm('Pay the invoice?')
    assert.equal(first.isError, undefined, first.text)
    s.slackSays(BOT_DM, '')
    const again = await s.askInDm('Shall I pay the invoice now?')
    assert.match(again.text, /you already asked the owner once/)
  })

  test('an app question replaced by a newer one does not reopen the Slack limit', async () => {
    const s = session()
    s.slackSays(BOT_DM, '')
    await s.askInDm('Pay the invoice?')
    s.turnOnly('dm')
    await s.ask('dm', 'Which branch?')
    await s.ask('dm', 'Deploy it too?')
    s.slackSays(BOT_DM, '')
    const again = await s.askInDm('Shall I pay the invoice now?')
    assert.match(again.text, /you already asked the owner once/)
  })

  test('archiving the chat drops it', async () => {
    const s = session()
    s.say('m1')
    await s.ask('m1', 'Which branch?')
    s.say('m2')
    await s.ask('m2', 'Deploy it?')
    const meta = threadMeta({ store: openStore(':memory:'), ledgers: s.ledgers, known: () => true, end: () => {}, erase: () => {}, live: () => false, kageletsAt: () => [], ownerChat: () => undefined })
    meta.command({ key: 'mac:m1', action: 'archive' })
    assert.deepEqual(s.cards(), [{ thread: 'mac:m2', what: 'Deploy it?' }])
  })
})

describe('a private ask from a Slack thread, with the app as the owner channel', () => {
  const app = () => session(undefined, 'app')
  const privately = (s: ReturnType<typeof session>, question: string, more: Record<string, unknown> = {}) =>
    s.reply({ channel: 'C1', thread_ts: '5.5', private: true, text: question, waiting: question, waiting_on: 'owner', brief: BRIEF, ...more })

  test('stores the plain question and its answers, never a kind, a reach or a draft, and posts nothing', async () => {
    const s = app()
    s.slackSays('C1', '5.5')
    await privately(s, 'Read the prod db?', { options: ['Yes', 'No'], kind: 'prod-read', reach: 'db.example.test', draft: 'Sure, go ahead.', draft_like: 'Sure' })
    assert.deepEqual(openWaiting(s.ledgers.text('waiting')).map(({ when: _, ...item }) => item),
      [{ thread: 'C1:5.5', link: '#ops', what: 'Read the prod db?', options: ['Yes', 'No'], brief: BRIEF }])
    assert.doesNotMatch(s.ledgers.text('waiting'), /prod-read|db\.example|go ahead/)
    assert.deepEqual(s.posts, [])
  })

  test('keeps the pull request it waits on, and only when that is a pull request link', async () => {
    const s = app(), url = 'https://github.com/acme/shop/pull/12'
    s.slackSays('C1', '5.5')
    await privately(s, 'Merge the fix?', { waits_on_pr: url })
    assert.equal(openWaiting(s.ledgers.text('waiting'))[0]!.pull, url)
    s.say('m1')
    await s.ask('m1', 'Merge the other one?', { waits_on_pr: url, options: ['Yes', 'No'] })
    const inChat = openWaiting(s.ledgers.text('waiting')).find(i => i.thread === 'mac:m1')!
    assert.deepEqual([inChat.pull, inChat.options, inChat.app], [url, ['Yes', 'No'], true])
    const other = app()
    other.slackSays('C1', '5.5')
    await privately(other, 'Merge the fix?', { waits_on_pr: 'the login one' })
    assert.equal(openWaiting(other.ledgers.text('waiting'))[0]!.pull, undefined)
  })

  test('an ask to stop a job is checked in the app and in private too', async () => {
    const chat = session()
    chat.say('dm')
    const inChat = await chat.ask('dm', 'Which colour?', { stops_job: 'ab12cd34' })
    const s = app()
    s.slackSays('C1', '5.5')
    const inPrivate = await privately(s, 'Which colour?', { stops_job: 'ab12cd34' })
    chat.turnOnly('dm')
    const toDm = await chat.reply({ channel: BOT_DM, thread_ts: '', private: true, text: 'Which colour?', waiting: 'Which colour?', waiting_on: 'owner', brief: BRIEF, stops_job: 'ab12cd34' })
    assert.match(toDm.text, /^not sent: /)
    for (const r of [inChat, inPrivate]) assert.match(r.text, /not a repeating job of this thread/)
    assert.deepEqual([chat.cards(), s.cards()], [[], []])
  })

  test('keeps the Slack rules: only the owner is waited on, and the same question is asked once a day', async () => {
    const s = app()
    s.slackSays('C1', '5.5')
    await privately(s, 'Sam checks it', { waiting_on: 'UTEAM0001' })
    assert.deepEqual(s.cards(), [])
    await privately(s, 'Merge it?')
    s.slackSays('C1', '5.5')
    const again = await privately(s, 'Merge it now?')
    assert.match(again.text, /you already asked the owner once/)
    assert.deepEqual(s.cards(), [])
  })
})
