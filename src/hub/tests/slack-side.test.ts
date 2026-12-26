import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { slackReached } from '../config.ts'
import { slackSide } from '../slack-side.ts'
import { openStore } from '../../runtime/store.ts'
import { openLedgers } from '../../runtime/ledger.ts'
import { localClients, localSlack } from '../../connectors/slack/absent.ts'
import { LOCAL_DM, type SlackSetup } from '../../core/slack-setup.ts'
import { answeredAsk, appWaitingRow, openWaiting } from '../../core/ledgers.ts'
import { slackConversation } from '../../core/conversations.ts'

function world(t: { after: (fn: () => void) => void }) {
  const dir = mkdtempSync(join(tmpdir(), 'kage-side-'))
  const store = openStore(join(dir, 'kage.db')), ledgers = openLedgers(dir), told: string[] = []
  t.after(() => { store.close(); rmSync(dir, { recursive: true, force: true }) })
  const keep = (text: string) => { told.push(text); return true }
  const side = (setup: SlackSetup, connect?: () => never | Promise<unknown>, more: { later?: (ms: number, run: () => void) => void; back?: () => void; reach?: () => Promise<boolean>; pause?: (ms: number) => Promise<void> } = {}) => slackSide({
    back: () => {}, ...more,
    setup, store, ledgers, dir, name: 'kage', keep,
    live: async () => {
      if (connect) await connect()
      const clients = localClients({ dm: 'D0REALDM00', keep })
      return { ...clients, slack: localSlack({ dir, name: 'kage', dm: 'D0REALDM00', keep }) }
    },
  })
  const mainChat = (chat: string) => store.seen('dm', slackConversation({ channel: chat, ts: '' }, chat), 'DM with Kage', 1)
  const open = () => openWaiting(ledgers.text('waiting')).map(w => [w.thread, w.what, w.options?.join('/') ?? ''])
  return { dir, store, ledgers, told, side, mainChat, open }
}

const refused = () => { throw Object.assign(new Error('An API error occurred: invalid_auth'), { data: { error: 'invalid_auth' } }) }

test('no Slack token: the hub runs without Slack and says nothing about it', async t => {
  const w = world(t)
  const got = await w.side({ kind: 'none' })
  assert.deepEqual(got.off, {})
  assert.equal(got.slack.ids.botDm, LOCAL_DM)
  assert.deepEqual(w.told, [])
})

test('Slack removed: the main chat keeps its id, and the owner is told once', async t => {
  const w = world(t)
  w.mainChat('D0REALDM00')
  const got = await w.side({ kind: 'none' })
  await w.side({ kind: 'none' })
  assert.equal(got.slack.ids.botDm, 'D0REALDM00')
  assert.equal(w.told.length, 1)
  assert.match(w.told[0]!, /Slack is disconnected/)
})

test('Slack half set up or refused: run without it, with the reason, told once per reason', async t => {
  const w = world(t)
  const partial = await w.side({ kind: 'partial', reason: 'slack.app is missing in secrets.json' })
  assert.equal(partial.off?.trouble, 'slack.app is missing in secrets.json')
  const bad = await w.side({ kind: 'ready' }, refused)
  await w.side({ kind: 'ready' }, refused)
  assert.match(bad.off!.trouble!, /refused the tokens \(invalid_auth\)/)
  assert.equal(w.told.length, 2)
  assert.match(w.told[1]!, /invalid_auth/)
})

test('a network fault is not a reason to drop Slack', async t => {
  const w = world(t)
  await assert.rejects(w.side({ kind: 'ready' }, () => { throw new Error('getaddrinfo ENOTFOUND slack.com') }), /ENOTFOUND/)
  assert.deepEqual(w.told, [])
})

test('while Slack cannot be reached, Kage tries again at a short, steady pace and connects at the first answer', async t => {
  const w = world(t), waits: number[] = []
  let tries = 0, connected = 0, status = ''
  const got = await w.side({ kind: 'ready' }, async () => { connected++ }, { reach: async () => ++tries > 200, pause: async ms => { waits.push(ms); status = readFileSync(join(w.dir, 'status'), 'utf8') } })
  assert.equal(got.off, undefined)
  assert.equal(connected, 1, 'it signs in once, after Slack answers')
  assert.equal(waits.length, 200)
  assert.match(status, new RegExp(`^waiting \\S+ pid ${process.pid} as @kage`))
  assert.ok(Math.max(...waits) <= 5_000, `the longest wait was ${Math.max(...waits)} ms`)
})

test('a start that reaches Slack at once never says it waits', async t => {
  const w = world(t)
  await w.side({ kind: 'ready' }, undefined, { reach: async () => true })
  assert.equal(existsSync(join(w.dir, 'status')), false)
})

test('any answer from Slack but a server fault means it can be reached', async t => {
  let status = 200
  t.mock.method(globalThis, 'fetch', async () => { if (!status) throw new TypeError('fetch failed'); return new Response('', { status }) })
  const seen: boolean[] = []
  for (status of [200, 429, 403, 503, 0]) seen.push(await slackReached())
  assert.deepEqual(seen, [true, true, true, false, false])
})

test('adding Slack moves the main chat and its open questions to the real DM, once', async t => {
  const w = world(t)
  w.mainChat(LOCAL_DM)
  w.ledgers.add('waiting', appWaitingRow('open', `${LOCAL_DM}:`, 'Which colour?', ['Red', 'Blue']))
  w.ledgers.add('waiting', ['open', `${LOCAL_DM}:`, '', 'Ship it?', 'money', 'x', 'U0AAAAAA', 'ask'])
  w.ledgers.add('waiting', ['open', `${LOCAL_DM}:1.000001`, '', 'From a meeting?'])
  w.ledgers.add('waiting', ['open', `${LOCAL_DM}:`, '', 'Stop the check?', '', '', '', '', '', '', '', '', 'https://github.com/a/b/pull/1', 'ab12'])
  const got = await w.side({ kind: 'ready' })
  await w.side({ kind: 'ready' })
  assert.equal(got.off, undefined)
  assert.equal(w.store.conversation('dm')!.conversation.chat, 'D0REALDM00')
  assert.deepEqual(w.open().sort(), [['D0REALDM00:', 'Ship it?', ''], ['D0REALDM00:', 'Stop the check?', ''], ['D0REALDM00:', 'Which colour?', 'Red/Blue'], [`${LOCAL_DM}:1.000001`, 'From a meeting?', '']])
  const stop = openWaiting(w.ledgers.text('waiting')).find(q => q.what === 'Stop the check?')!
  assert.deepEqual([stop.stopsJob, stop.pull], ['ab12', 'https://github.com/a/b/pull/1'])
  assert.equal(answeredAsk({ fromOwner: true, meta: { channel: 'mac', thread_ts: 'dm' } }, w.ledgers.text('waiting'), 'D0REALDM00'), 'D0REALDM00:')
})

test('a move cut in the middle finishes on the next start with no doubled question', async t => {
  const w = world(t)
  w.mainChat(LOCAL_DM)
  w.ledgers.add('waiting', appWaitingRow('open', `${LOCAL_DM}:`, 'Which colour?'))
  w.ledgers.add('waiting', appWaitingRow('open', 'D0REALDM00:', 'Which colour?'))
  await w.side({ kind: 'ready' })
  assert.deepEqual(w.open(), [['D0REALDM00:', 'Which colour?', '']])
  assert.equal(w.store.conversation('dm')!.conversation.chat, 'D0REALDM00')
})

test('a failed secret command is run again, and Kage asks to restart once it answers', async t => {
  const w = world(t), due: (() => void)[] = []
  let back = 0
  const got = await w.side({ kind: 'partial', reason: 'secrets.json slack.bot: its command failed or printed nothing', retry: ['echo xoxb-TEST'] }, undefined, { later: (_, run) => due.push(run), back: () => back++ })
  assert.match(got.off!.trouble!, /slack\.bot.*Kage tries it again by itself/)
  assert.match(w.told[0]!, /tries it again/)
  due.shift()!()
  for (let i = 0; i < 200 && !back; i++) await new Promise(r => setTimeout(r, 10))
  assert.equal(back, 1)
})
