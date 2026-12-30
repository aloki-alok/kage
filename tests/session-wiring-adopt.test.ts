import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { sessionKey, type Conversation } from '../src/core/conversations.ts'
import type { Task } from '../src/core/task.ts'
import { claudeProject } from '../src/runtime/tmux-panes.ts'
import { openStore } from '../src/runtime/store.ts'
import { until } from './local-hub.ts'
import { OWNER, paneFor, wiringHub } from './session-wiring-hub.ts'

const thread = (ts: string): Conversation => ({ connector: 'slack', chat: 'C0TEST1', kind: 'channel', thread: ts })
const [PANE, GONE, KEPT] = [thread('1.000001'), thread('2.000001'), thread('3.000001')]
const [paneKey, goneKey, keptKey] = [PANE, GONE, KEPT].map(c => sessionKey(c))
const owner = (ts: string): Task => ({ type: 'task', content: 'say hello', fromOwner: true, from: OWNER, meta: { channel: 'C0TEST1', thread_ts: ts, place: '#test', permalink: '' }, origin: { channel: 'C0TEST1', ts: `${ts}9`, thread: ts } })

async function restarted(ownerKeyKept: boolean) {
  let pane: ReturnType<typeof paneFor> | undefined
  const hub = await wiringHub({ harness: { maxSessions: 30 } }, {}, home => {
    const store = openStore(`${home.dir}/kage.db`)
    for (const c of [PANE, GONE, KEPT]) store.seen(sessionKey(c), c, '#test', Date.now())
    store.saveSessions({ [paneKey!]: 'id-pane', [goneKey!]: 'id-gone', [keptKey!]: 'id-kept' })
    const project = claudeProject(realpathSync(home.home)).replace(process.env.HOME!, home.home)
    mkdirSync(project, { recursive: true })
    writeFileSync(`${project}/id-kept.jsonl`, '')
    if (ownerKeyKept) writeFileSync(`${home.dir}/owner.key`, 'a'.repeat(64), { mode: 0o600 })
    pane = paneFor(home.env, 'id-pane')
  })
  return { hub, pane: pane!, saved: () => Object.keys(hub.store().sessions()).sort(), close: async () => { pane!.close(); await hub.close() } }
}

describe('a hub that starts beside tmux panes', () => {
  test('takes a running pane as that thread\'s live session, until the owner stops it', { timeout: 120_000 }, async () => {
    const at = await restarted(true)
    try {
      assert.deepEqual(at.saved(), [paneKey, keptKey].sort())
      assert.deepEqual([await at.hub.ask('panes'), await at.hub.ask('live')], [[paneKey], [paneKey]])
      await at.hub.deliver(PANE, owner('1.000001'))
      assert.deepEqual(await at.hub.ask('started'), [])
      await at.hub.deliver(KEPT, owner('3.000001'))
      assert.deepEqual(await at.hub.ask('started'), [keptKey])
      assert.equal(at.pane.panes().includes(at.pane.pane), true)
      await at.hub.ask('stop', { c: PANE, by: OWNER })
      await until('closed pane', 10_000, async () => !at.pane.panes().includes(at.pane.pane), at.hub.log)
      await at.hub.deliver(PANE, owner('1.000001'))
      assert.deepEqual(await at.hub.ask('started'), [keptKey, paneKey])
      assert.deepEqual(await at.hub.ask('panes'), [])
    } finally { await at.close() }
  })

  test('closes a pane from before a new owner key, and forgets a session with no transcript', { timeout: 120_000 }, async () => {
    const at = await restarted(false)
    try {
      assert.deepEqual(at.saved(), [keptKey])
      assert.deepEqual([await at.hub.ask('panes'), await at.hub.ask('live'), at.pane.panes().includes(at.pane.pane)], [[], [], false])
    } finally { await at.close() }
  })
})
