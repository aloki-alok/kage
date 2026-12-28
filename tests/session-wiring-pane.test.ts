import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { until } from './local-hub.ts'
import { OWNER, wiringHub } from './session-wiring-hub.ts'

test('a pane session starts inside the sandbox the settings ask for', { timeout: 120_000 }, async () => {
  const hub = await wiringHub({ harness: { runtime: 'tmux', sandbox: true } }, {}, home => {
    writeFileSync(join(home.home, 'bin', 'tmux'), `#!/bin/sh\ncase "$1" in new-session|new-window|split-window) printf '%s\\n' "$@" > "$HOME/pane-command"; echo %1 ;; list-panes|has-session) exit 1 ;; esac\n`, { mode: 0o755 })
  })
  try {
    await hub.deliver({ connector: 'slack', chat: 'C0TEST1', kind: 'channel', thread: '1.000001' }, {
      type: 'task', content: 'say hello', fromOwner: true, from: OWNER, meta: { channel: 'C0TEST1', thread_ts: '1.000001', place: '#test', permalink: '' }, origin: { channel: 'C0TEST1', ts: '1.0000011', thread: '1.000001' },
    })
    const file = join(hub.home, 'pane-command'), name = 'KAGE_PANE_SETTINGS='
    const given = await until('pane command', 30_000, async () => existsSync(file) && readFileSync(file, 'utf8').split('\n').find(line => line.startsWith(name)), hub.log)
    const settings = JSON.parse(given.slice(name.length)) as { sandbox?: { enabled: boolean; filesystem: { denyRead: string[] } } }
    assert.equal(settings.sandbox?.enabled, true)
    assert.ok(settings.sandbox.filesystem.denyRead.includes(`${hub.dir}/owner.key*`))
  } finally {
    await hub.close()
  }
})
