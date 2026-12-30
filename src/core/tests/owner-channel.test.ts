import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ownerChannel } from '../owner-channel.ts'

const setup = (pick: 'slack' | 'whatsapp' | 'app' | undefined, wa?: (t: string) => Promise<boolean>, app?: { present: boolean; saves?: boolean }) => {
  const sent: string[] = []
  const slack = async (t: string) => { sent.push(`slack: ${t}`); return true }
  const whatsapp = wa && (async (t: string) => { const ok = await wa(t); if (ok) sent.push(`whatsapp: ${t}`); return ok })
  const kept = (t: string) => { if (app?.saves === false) return false; sent.push(`app: ${t}`); return true }
  return { sent, owner: ownerChannel({ pick: () => pick, slack, ...(whatsapp && { whatsapp }), ...(app && { app: { holds: () => app.present, keep: kept } }) }) }
}

test('with no choice, the owner hears on Slack', async () => {
  const t = setup(undefined, async () => true)
  assert.equal(await t.owner.say('hi'), true)
  assert.deepEqual(t.sent, ['slack: hi'])
})
test('with whatsapp chosen, the owner hears on WhatsApp only', async () => {
  const t = setup('whatsapp', async () => true)
  await t.owner.say('hi')
  assert.deepEqual(t.sent, ['whatsapp: hi'])
})
test('if the WhatsApp send fails or throws, the same text goes to Slack, so nothing is lost', async () => {
  const failed = setup('whatsapp', async () => false)
  await failed.owner.say('one')
  const threw = setup('whatsapp', async () => { throw new Error('bridge down') })
  assert.equal(await threw.owner.say('two'), true)
  assert.deepEqual([...failed.sent, ...threw.sent], ['slack: one', 'slack: two'])
})
test('a line that reached the owner on WhatsApp is reported once, so it counts as a post; one that fell back to Slack is not (#242)', async () => {
  const told: string[] = []
  const owner = (ok: boolean) => ownerChannel({ pick: () => 'whatsapp', slack: async () => true, whatsapp: async () => ok, onWhatsapp: t => told.push(t) })
  await owner(true).say('sent')
  await owner(false).say('fell back')
  assert.deepEqual(told, ['sent'])
})
test('with whatsapp chosen but not running, the owner hears on Slack', async () => {
  const t = setup('whatsapp')
  await t.owner.say('hi')
  assert.deepEqual(t.sent, ['slack: hi'])
})
test('with app chosen and the app open, the note is kept for the app and not posted to Slack', async () => {
  const t = setup('app', undefined, { present: true })
  assert.equal(await t.owner.say('hi'), true)
  assert.deepEqual(t.sent, ['app: hi'])
})
test('with app chosen and the app closed, the note goes to the Slack DM', async () => {
  const t = setup('app', undefined, { present: false })
  assert.equal(await t.owner.say('hi'), true)
  assert.deepEqual(t.sent, ['slack: hi'])
})
test('an open app gets nothing unless app is the chosen channel', async () => {
  const t = setup('slack', undefined, { present: true })
  await t.owner.say('hi')
  assert.deepEqual(t.sent, ['slack: hi'])
})
test('with app chosen and the note not saved for the app, it goes to the Slack DM', async () => {
  const t = setup('app', undefined, { present: true, saves: false })
  assert.equal(await t.owner.say('hi'), true)
  assert.deepEqual(t.sent, ['slack: hi'])
})

test('a line the hub defers is parked and not sent, and the rest is sent at once', async () => {
  const sent: string[] = [], parked: string[] = []
  const owner = ownerChannel({ pick: () => undefined, slack: async t => { sent.push(t); return true }, defer: t => t === 'later', park: t => void parked.push(t) })
  assert.equal(await owner.say('later'), true)
  await owner.say('now')
  assert.deepEqual({ sent, parked }, { sent: ['now'], parked: ['later'] })
})

test('an open app keeps a deferrable line first, so it is not parked for the working hours', async () => {
  const kept: string[] = [], parked: string[] = []
  const owner = ownerChannel({ pick: () => 'app', slack: async () => true, app: { holds: () => true, keep: t => { kept.push(t); return true } }, defer: () => true, park: t => void parked.push(t) })
  await owner.say('note')
  assert.deepEqual({ kept, parked }, { kept: ['note'], parked: [] })
})

test('a second try of a notice writes no app note and reports no new post', async () => {
  const said: unknown[] = []
  const owner = (pick: 'slack' | 'whatsapp') => ownerChannel({ pick: () => pick, slack: async (_text, noted) => { said.push(['slack', noted]); return true }, whatsapp: async () => true, onWhatsapp: () => { said.push('app note') }, app: { holds: () => true, keep: () => { said.push('app note'); return true } } })
  await owner('slack').say('x', false, false)
  await owner('whatsapp').say('x', false, false)
  assert.deepEqual([...said], [['slack', false]])
  await ownerChannel({ pick: () => 'app', slack: async (_text, noted) => { said.push(['slack', noted]); return true }, app: { holds: () => true, keep: () => { said.push('app note'); return true } } }).say('x', false, false)
  assert.deepEqual(said, [['slack', false], ['slack', false]])
})

test('a line the hub keeps quiet reaches no channel, even with the app open, and the caller counts it as told', async () => {
  const sent: string[] = [], quiet: string[] = []
  const owner = ownerChannel({ pick: () => 'app', slack: async t => { sent.push(t); return true }, app: { holds: () => true, keep: t => { sent.push(t); return true } }, quiet: t => t === 'back up' && !!quiet.push(t) })
  assert.equal(await owner.say('back up'), true)
  await owner.say('act on this')
  assert.deepEqual({ sent, quiet }, { sent: ['act on this'], quiet: ['back up'] })
})
