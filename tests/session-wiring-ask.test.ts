import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { sessionKey, type Conversation } from '../src/core/conversations.ts'
import { BRIEF } from '../src/core/tests/sample-brief.ts'
import { until } from './local-hub.ts'
import { OWNER, wiringHub } from './session-wiring-hub.ts'

test('a session of the hub judges its owner asks by the policy the setting names', { timeout: 120_000 }, async () => {
  const hub = await wiringHub({ owner: { decidePolicy: '~/mine.md' } }, {}, home => {
    writeFileSync(join(home.home, 'mine.md'), 'The owner decides: a release.')
    const claude = join(home.home, 'bin', 'claude'), sessions = readFileSync(claude, 'utf8').replace('#!/bin/sh\n', '')
    writeFileSync(claude, `#!/bin/sh\ncase "$*" in *--no-session-persistence*) cat > /dev/null; echo 'VERDICT: AGENT'; exit ;; esac\n${sessions}`)
  })
  try {
    const thread: Conversation = { connector: 'slack', chat: 'C0TEST1', kind: 'channel', thread: '1.000001' }
    await hub.deliver(thread, { type: 'task', content: 'Task from Sam: PLEASE-HANG build it', fromOwner: true, from: OWNER, meta: { channel: 'C0TEST1', thread_ts: '1.000001', place: '#test', permalink: '' }, origin: { channel: 'C0TEST1', ts: '1.0000011', thread: '1.000001' } }, 'main')
    const key = sessionKey(thread, { lane: 'main' })
    await hub.session(key)
    await until('the task in its turn', 30_000, async () => await hub.ask<number>('open', { key }) > 0, hub.log)
    const said = await hub.ask<{ refused: boolean; text: string }>('use', { key, tool: 'reply', args: { channel: 'C0TEST1', thread_ts: '1.000001', text: 'Build it?', waiting: 'Build it?', waiting_on: 'owner', brief: BRIEF } })
    assert.match(said.text, /the second ask goes through/)
  } finally {
    await hub.close()
  }
})
