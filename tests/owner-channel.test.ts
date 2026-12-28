import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { openLedgers } from '../src/runtime/ledger.ts'
import { openStore } from '../src/runtime/store.ts'
import { deferredApprovals } from '../src/runtime/deferred-approvals.ts'
import { freePort } from '../src/runtime/tests/phone-door-setup.ts'
import { boot, fakeSlack, fakeWaha, install } from './owner-channel-hub.ts'

const TOKENS = { user: 'xoxp-FAKE-user', bot: 'xoxb-FAKE-bot', app: 'xapp-FAKE-app', signing: '0123456789abcdef0123456789abcdef' }
const WAHA_KEYS = { WAHA_API_KEY: 'FAKE-waha-key', WHATSAPP_HOOK_HMAC_KEY: 'FAKE-hmac-key' }

type Setup = { slackOn: boolean; whatsappOn: boolean; whatsappSwitch?: false; channel?: string }

async function world(t: TestContext, o: Setup) {
  const slack = await fakeSlack(), waha = await fakeWaha(), home = install()
  const hubs: Awaited<ReturnType<typeof boot>>[] = []
  t.after(async () => { for (const h of hubs) await h.stop(); slack.close(); waha.close(); home.remove() })
  const hookPort = await freePort()
  const configure = (channel = o.channel) => home.write('config.json', {
    version: 1, autoUpdate: false, report: { enabled: false }, slack: { transport: 'socket' },
    ...channel && { owner: { channel } }, connectors: { whatsapp: { ...o.whatsappSwitch === false && { on: false }, wahaUrl: waha.url, hookPort } },
  })
  configure()
  home.write('secrets.json', { ...o.slackOn && { slack: TOKENS }, ...o.whatsappOn && { waha: WAHA_KEYS } })
  const start = async () => { const hub = await boot(home, { KAGE_SLACK_API: `${slack.url}/api` }); hubs.push(hub); return hub }
  const reached = (text: string) => ({ slack: slack.posts.filter(p => p === text).length, whatsapp: waha.sends.filter(p => p.includes(text)).length })
  return { slack, waha, home, configure, start, reached }
}

type Hub = Awaited<ReturnType<typeof boot>>
type World = Awaited<ReturnType<typeof world>>

async function went(w: World, hub: Hub, text: string) {
  const state = await hub.state()
  return { ...w.reached(text), note: state.notes.includes(text), kept: state.kept.includes(text) }
}

const SLACK = { slack: 1, whatsapp: 0, note: true, kept: false }
const WHATSAPP = { slack: 0, whatsapp: 1, note: true, kept: false }
const APP = { slack: 0, whatsapp: 0, note: true, kept: true }
const APP_WITHOUT_SLACK = { slack: 0, whatsapp: 0, note: true, kept: false }

const sentOn = async (w: World, hub: Hub, channel: string | undefined, text: string) => {
  await hub.channel(channel)
  assert.equal(await hub.say({ text }), true, text)
  return went(w, hub, text)
}

test('with Slack on, each setting picks its channel, and it is read at send time', { timeout: 60_000 }, async t => {
  const w = await world(t, { slackOn: true, whatsappOn: true })
  const hub = await w.start()
  assert.deepEqual(await sentOn(w, hub, undefined, 'unset'), SLACK)
  assert.deepEqual(await sentOn(w, hub, 'slack', 'set to slack'), SLACK)
  assert.deepEqual(await sentOn(w, hub, 'whatsapp', 'set to whatsapp'), WHATSAPP)
  assert.ok((await hub.state()).events.includes('post hub notice:other owner whatsapp'), 'the WhatsApp copy is in the events')
  assert.deepEqual(await sentOn(w, hub, 'app', 'app with no window'), SLACK)
  await hub.window()
  assert.deepEqual(await sentOn(w, hub, 'app', 'app with a window'), APP)
  assert.equal(await hub.say({ text: 'not to be noted', noted: false }), true)
  assert.deepEqual(await went(w, hub, 'not to be noted'), { ...SLACK, note: false })
  await hub.channel('whatsapp')
  await hub.say({ text: 'quiet copy', noted: false })
  assert.deepEqual(await went(w, hub, 'quiet copy'), { ...WHATSAPP, note: false })
  await hub.channel('app')
  await hub.away()
  assert.deepEqual(await sentOn(w, hub, 'app', 'app while away'), SLACK)
  assert.equal((await hub.state()).phone, '+10000000000', 'the profile is filled from the WhatsApp address in settings')
})

test('calm mode holds a log notice back, and force sends it', { timeout: 60_000 }, async t => {
  const w = await world(t, { slackOn: true, whatsappOn: false })
  const hub = await w.start()
  assert.equal(await hub.say({ text: 'bridge is back', notice: 'whatsappBack' }), true)
  assert.deepEqual(await went(w, hub, 'bridge is back'), { slack: 0, whatsapp: 0, note: false, kept: false })
  assert.ok((await hub.state()).events.includes('post hub notice:whatsappBack log other'), 'the held notice is in the events')
  await hub.say({ text: 'bridge is back', notice: 'whatsappBack', force: true })
  assert.deepEqual(await went(w, hub, 'bridge is back'), SLACK)
  assert.deepEqual(await sentOn(w, hub, 'whatsapp', 'whatsapp with no WhatsApp'), SLACK)
  await hub.notices('all')
  assert.equal(await hub.say({ text: 'bridge is back again', notice: 'whatsappBack' }), true)
  assert.deepEqual(await went(w, hub, 'bridge is back again'), SLACK, 'every notice is sent when the owner asks for all')
})

test('with the WhatsApp connector switched off, its keys alone send nothing there', { timeout: 60_000 }, async t => {
  const w = await world(t, { slackOn: true, whatsappOn: true, whatsappSwitch: false })
  assert.deepEqual(await sentOn(w, await w.start(), 'whatsapp', 'switched off'), SLACK)
})

test('with Slack off, WhatsApp is used only when set, and the rest is kept in the app', { timeout: 60_000 }, async t => {
  const w = await world(t, { slackOn: false, whatsappOn: true })
  const hub = await w.start()
  await hub.window()
  assert.deepEqual(await sentOn(w, hub, 'whatsapp', 'off and whatsapp'), WHATSAPP)
  assert.deepEqual(await sentOn(w, hub, 'slack', 'off and slack'), APP_WITHOUT_SLACK)
  assert.deepEqual(await sentOn(w, hub, 'app', 'off and app'), APP_WITHOUT_SLACK)
  assert.deepEqual(await sentOn(w, hub, undefined, 'off and unset'), APP_WITHOUT_SLACK)
  w.waha.fault.send = 'refuse'
  assert.deepEqual(await sentOn(w, hub, 'whatsapp', 'off and refused'), { ...APP_WITHOUT_SLACK, whatsapp: 1 })
  await hub.breakNotes()
  assert.equal(await hub.say({ text: 'nowhere to keep it' }), false)
})

test('with Slack off and no WhatsApp, the whatsapp setting keeps the note in the app', { timeout: 60_000 }, async t => {
  const w = await world(t, { slackOn: false, whatsappOn: false })
  const hub = await w.start()
  assert.deepEqual(await sentOn(w, hub, 'whatsapp', 'no whatsapp here'), APP_WITHOUT_SLACK)
})

test('a refused or failed WhatsApp send goes to Slack, and Slack refusals are told as before', { timeout: 60_000 }, async t => {
  const w = await world(t, { slackOn: true, whatsappOn: true, channel: 'whatsapp' })
  const hub = await w.start()
  for (const fault of ['refuse', 'drop'] as const) {
    w.waha.fault.send = fault
    assert.equal(await hub.say({ text: `whatsapp ${fault}` }), true)
    assert.deepEqual(await went(w, hub, `whatsapp ${fault}`), { ...SLACK, whatsapp: 1 })
  }
  assert.ok(!(await hub.state()).events.includes('post hub notice:other owner whatsapp'), 'no WhatsApp copy for a send that failed')
  await hub.channel('slack')
  w.slack.refusal.error = 'channel_not_found'
  assert.equal(await hub.say({ text: 'slack says no' }), false)
  assert.deepEqual((await hub.state()).unsent, [])
  assert.ok((await hub.state()).notes.includes('slack says no'))
  w.slack.refusal.error = 'internal_error'
  assert.equal(await hub.say({ text: 'slack is down' }), true)
  assert.deepEqual((await hub.state()).unsent, ['slack is down'])
  w.slack.refusal.error = undefined
  await hub.channel('app')
  await hub.window()
  await hub.breakNotes()
  await hub.say({ text: 'app cannot keep it' })
  assert.equal(w.reached('app cannot keep it').slack, 1)
})

test('a note kept for the app is still there after a restart, and goes to Slack with no window', { timeout: 60_000 }, async t => {
  const w = await world(t, { slackOn: true, whatsappOn: false, channel: 'app' })
  const before = await w.start()
  await before.window()
  await before.say({ text: 'kept over a restart' })
  await before.sweep()
  assert.deepEqual(await went(w, before, 'kept over a restart'), APP)
  assert.ok((await before.state()).events.includes('post hub notice:other owner other'), 'a note kept for the app is in the events')
  await before.stop()
  const after = await w.start()
  await after.sweep()
  assert.deepEqual(await went(w, after, 'kept over a restart'), { slack: 1, whatsapp: 0, note: true, kept: false })
})

function asleepNow(dir: string) {
  const hour = (new Date().getHours() + 12) % 24
  const store = openStore(join(dir, 'kage.db'))
  store.save('owner-profile', { facts: {}, replies: Array.from({ length: 24 }, (_, h) => h === hour ? 500 : 0) })
  store.close()
}

test('out of hours, Slack off keeps a notice in the app at once, and Slack on parks it', { timeout: 60_000 }, async t => {
  for (const [slackOn, channel, held] of [[false, 'whatsapp', []], [false, 'app', []], [true, 'slack', ['late news']]] as const) {
    const w = await world(t, { slackOn, whatsappOn: false, channel })
    asleepNow(w.home.dir)
    const hub = await w.start()
    await hub.say({ text: 'late news', notice: 'dailyRoundup' })
    const state = await hub.state()
    assert.deepEqual([state.held, state.notes.includes('late news'), w.reached('late news').slack], [held, !slackOn, 0], `${channel}, Slack on: ${slackOn}`)
  }
})

function openCard(dir: string, posted: boolean) {
  const store = openStore(join(dir, 'kage.db'))
  const meta = { channel: 'DKAGE', thread_ts: '', place: 'DM with Kage', permalink: '' }
  deferredApprovals(store).add({ id: 'c1', key: 'dm', tool: 'Bash', input: { command: 'ls kept-card' }, task: { type: 'task', content: 'x', meta, origin: { channel: 'DKAGE', ts: '' }, fromOwner: true } }, Date.now())
  store.close()
  if (!posted) return
  const ledgers = openLedgers(dir)
  ledgers.add('posted', ['D0TESTDM1', '1700000000.000009', 'card', 'c1'])
  ledgers.close()
}

async function cardsAfterRestart(t: TestContext, o: Setup & { posted?: boolean }) {
  const w = await world(t, o)
  openCard(w.home.dir, !!o.posted)
  const hub = await w.start()
  await hub.sweep()
  await hub.sweep()
  const cards = w.slack.posts.filter(p => p.includes('kept-card'))
  return { cards, state: await hub.state() }
}

test('an open card kept for the app before a restart is posted to Slack once', { timeout: 60_000 }, async t => {
  const { cards, state } = await cardsAfterRestart(t, { slackOn: true, whatsappOn: false, channel: 'app' })
  assert.equal(cards.length, 1)
  assert.match(cards[0]!, /kept for the app before a restart/)
  assert.match(state.posted, /D0TESTDM1\t1700000000\.000001\tcard\tc1/)
})

for (const [name, setup] of [
  ['the channel is Slack', { slackOn: true, whatsappOn: false, channel: 'slack' }],
  ['the card was posted before', { slackOn: true, whatsappOn: false, channel: 'app', posted: true }],
  ['Slack is off', { slackOn: false, whatsappOn: false, channel: 'app' }],
] as const) test(`no card is restored when ${name}`, { timeout: 60_000 }, async t => {
  const { cards, state } = await cardsAfterRestart(t, setup)
  assert.deepEqual(cards, [])
  assert.ok(!state.notes.some(n => n.includes('kept-card')), state.notes.join())
})
