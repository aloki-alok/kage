import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { localClients, localSlack } from '../absent.ts'
import { LOCAL_DM, LOCAL_OWNER } from '../../../core/slack-setup.ts'

const kept = () => { const texts: string[] = []; return { texts, keep: (t: string) => { texts.push(t); return true } } }

test('a post to the owner DM is kept in the app, whichever id the DM has', async () => {
  const k = kept(), { bot, user } = localClients({ dm: 'D0REAL', keep: k.keep })
  const first = await bot.chat.postMessage({ channel: 'D0REAL', text: 'one' })
  const second = await user.chat.postMessage({ channel: LOCAL_DM, thread_ts: first.ts!, text: 'two' })
  await bot.chat.postMessage({ channel: 'mac', text: 'three' })
  assert.deepEqual(k.texts, ['one', 'two', 'three'])
  assert.match(first.ts!, /^\d+\.\d{6}$/)
  assert.notEqual(first.ts, second.ts)
})

test('any other use of Slack fails with a sentence a session can read', async () => {
  const k = kept(), { bot, user } = localClients({ dm: LOCAL_DM, keep: k.keep })
  await assert.rejects(bot.chat.postMessage({ channel: 'C0ELSE', text: 'x' }), /Slack is not connected on this computer/)
  await assert.rejects(user.conversations.history({ channel: LOCAL_DM }), /Slack is not connected/)
  await assert.rejects(user.search.messages({ query: 'q' }), /Slack is not connected/)
  assert.deepEqual(k.texts, [])
})

test('a post that cannot be kept fails, it does not say ok', async () => {
  const { bot } = localClients({ dm: LOCAL_DM, keep: () => false })
  await assert.rejects(bot.chat.postMessage({ channel: LOCAL_DM, text: 'x' }))
})

test('the local side has nobody from Slack in it, keeps what is for the owner and writes its status', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-absent-'))
  try {
    const k = kept(), side = localSlack({ dir, name: 'kage', dm: LOCAL_DM, keep: k.keep })
    assert.equal(side.ids.owner, LOCAL_OWNER)
    assert.equal(side.ids.botDm, LOCAL_DM)
    assert.deepEqual([side.ids.teammates, side.ids.trusted, side.ids.apps], [[], [], []])
    side.allow({ teammates: ['U0MATE'], trusted: ['U0MATE'], apps: ['A0APP'] })
    assert.deepEqual([side.ids.teammates, side.ids.trusted, side.ids.apps], [[], [], []])
    assert.equal(await side.notifyOwner('hello'), true)
    assert.deepEqual(k.texts, ['hello'])
    await assert.rejects(side.say('post this'), /Slack is not connected/)
    await assert.rejects(side.replay('slack:C1:1.1', '{}'), /Slack is not connected/)
    await side.start()
    assert.match(readFileSync(join(dir, 'status'), 'utf8'), new RegExp(`^local \\S+ pid ${process.pid} as @kage\\n$`))
    await localSlack({ dir, name: 'kage', dm: LOCAL_DM, keep: k.keep, trouble: 'Slack refused the tokens (invalid_auth)' }).start()
    assert.match(readFileSync(join(dir, 'status'), 'utf8'), /^refused \S+ pid \d+ as @kage: Slack refused the tokens \(invalid_auth\)\n$/)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
