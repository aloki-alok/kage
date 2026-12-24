import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as d from '../doctor.ts'
import { loginLine } from '../claude-login.ts'
import { namesTerminal } from '../terminal-words.ts'

const failing: d.Line[] = [
  d.hubKeyLine({ refused: 'x' })!,
  d.toolsLine({ nodeVersion: '1.0.0', claude: false, tmuxNeeded: false, tmux: false }),
  ...d.tokenLines({ hasSettings: false, dir: '/x', slack: {} }),
  ...d.tokenLines({ hasSettings: true, dir: '/x', file: '/x/secrets.json', slack: { app: false, user: 'unavailable' }, failed: [{ path: 'slack.bot', command: 'op read x' }] }),
  d.sandboxLine({ on: true, platform: 'darwin', sandboxExec: false, bwrap: false, socat: false }),
  d.sandboxLine({ on: true, platform: 'linux', sandboxExec: false, bwrap: false, socat: false }),
  d.pluginLine(false),
  ...d.sessionLines({ runtime: 'sdk', sdkLoads: false }),
  ...d.sessionLines({ runtime: 'tmux', route: 'plugin', plugin: false, orgApproved: false }),
  ...d.serviceLines({ name: 'kage', installed: true, running: false, stale: true, oldTmux: false }),
  ...d.serviceLines({ name: 'kage', installed: false, running: false, stale: false, oldTmux: true }),
  d.lingerLine({ kind: 'systemd', linger: 'no', user: 'someone' })!,
  ...d.bootNotes({ boots: undefined, now: 0, darwin: true }),
  ...d.slackLines({ transport: 'http', signing: false, connected: false, status: '', version: '1' }),
  ...d.slackLines({ transport: 'socket', connected: false, status: '', version: '1' }),
  ...d.slackLines({ transport: 'http', signing: true, connected: true, status: '', version: '1', route: { url: 'https://x.example', answer: 500 } }),
  d.chromeLine(0, 10_000, 1),
  d.chromeLine(10_000_000, 10_000, 1_000, '1', '2'),
  d.pathNote(false)!,
  d.ownerChannelLine('whatsapp', false)!,
  d.whatsappLine({ reached: false }, { url: 'http://127.0.0.1:1', qr: '/x/waha/qr.sh' }),
  loginLine({ kind: 'signed-out' }, 0),
]

test('every problem the doctor names has words for the app that name no command or path', () => {
  const shown = failing.filter(l => l.kind !== 'ok').map(l => l.app?.say ?? l.text)
  assert.ok(shown.length > 20)
  assert.deepEqual(shown.filter(namesTerminal), [])
})

test('the terminal keeps its own words', () => {
  assert.equal(d.render(d.serviceLines({ name: 'kage', installed: false, running: false, stale: false, oldTmux: false })[0]!), 'FAIL  not running: kage start')
})
