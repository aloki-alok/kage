import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { runnerLines, applyFixes, stillFixed, doctorBug, doctorNews, failureNews, repeatedFailures, ownerChannelLine, autoUpdateNote, bootNotes, chromeLine, jevLine, keyLines, lingerLine, nodeOk, pathNote, render, report, serviceLines, sessionLines, slackLines, pluginLine, sandboxLine, tokenLines, toolsLine, whatsappLine , type Line } from '../doctor.ts'

const text = (ls: { kind: string; text: string }[]) => ls.map(l => `${l.kind}:${l.text}`)

describe('doctor output', () => {
  test('a line renders as ok, FAIL or note, padded to six columns', () => {
    assert.equal(render({ kind: 'ok', text: 'x' }), 'ok    x')
    assert.equal(render({ kind: 'fail', text: 'x' }), 'FAIL  x')
    assert.equal(render({ kind: 'note', text: 'x' }), 'note  x')
  })
  test('the last line is All good only when nothing fails, and notes do not fail', () => {
    const good = report([{ kind: 'ok', text: 'a' }, { kind: 'note', text: 'b' }], 'kage')
    assert.equal(good.ok, true)
    assert.equal(good.text, 'ok    a\nnote  b\nAll good. Tag @kage in Slack to try it.')
    const bad = report([{ kind: 'fail', text: 'a' }], 'kage')
    assert.equal(bad.ok, false)
    assert.equal(bad.text, 'FAIL  a')
  })
})

describe('decisions', () => {
  test('node 22.18 is the floor', () => {
    assert.deepEqual(['22.17.9', '22.18.0', '23.0.0', '21.9.0'].map(nodeOk), [false, true, true, false])
  })
  test('tools: tmux counts only for the tmux runtime', () => {
    const f = { nodeVersion: '22.18.0', claude: true, tmuxNeeded: false, tmux: false }
    assert.equal(toolsLine(f).kind, 'ok')
    assert.equal(toolsLine({ ...f, claude: false }).kind, 'fail')
    assert.equal(toolsLine({ ...f, tmuxNeeded: true }).kind, 'fail')
  })
  test('tools: a FAIL names each missing tool and how to get it', () => {
    assert.equal(toolsLine({ nodeVersion: '20.1.0', claude: false, tmuxNeeded: false, tmux: false }).text,
      'tools: Node 20.1.0 is too old, Kage needs 22.18+ (macOS: brew upgrade node); Claude Code is missing (https://code.claude.com/docs/en/quickstart)')
  })
  test('no settings is one FAIL that names the folder', () => {
    assert.deepEqual(text(tokenLines({ hasSettings: false, dir: '/c', mode: undefined, slack: {} })), ['fail:tokens: no settings in /c. Run kage slack app, then kage slack save'])
  })
  test('tokens: a loose file mode and a rejected token each fail', () => {
    const ls = tokenLines({ hasSettings: true, dir: '/c', file: '/c/secrets.json', mode: '644', slack: { app: true, user: false, bot: true } })
    assert.deepEqual(text(ls), [
      'fail:token file: run chmod 600 /c/secrets.json',
      'ok:SLACK_APP_TOKEN accepted by Slack',
      'fail:SLACK_USER_TOKEN: missing or rejected. Run kage slack save again',
      'ok:SLACK_BOT_TOKEN accepted by Slack',
    ])
  })
  test('tokens over HTTP: the app token is not used, so its absence is no failure', () => {
    const ls = tokenLines({ hasSettings: true, dir: '/c', file: '/c/secrets.json', mode: '600', transport: 'http', slack: { user: true, bot: true } })
    assert.deepEqual(text(ls), ['ok:token file is private (600)', 'ok:SLACK_USER_TOKEN accepted by Slack', 'ok:SLACK_BOT_TOKEN accepted by Slack'])
  })
  test('tokens: a secret whose command failed names the secret and the command, in place of the Slack line', () => {
    const ls = tokenLines({ hasSettings: true, dir: '/c', file: '/c/secrets.json', mode: '600', slack: { app: true, user: true, bot: false },
      failed: [{ path: 'slack.bot', command: 'op read op://kage/bot' }, { path: 'jevKey', command: 'pass show kage/jev' }] })
    assert.deepEqual(text(ls), [
      'ok:token file is private (600)',
      'ok:SLACK_APP_TOKEN accepted by Slack',
      'ok:SLACK_USER_TOKEN accepted by Slack',
      'fail:secrets.json slack.bot: its command failed or printed nothing. Run it in a terminal to see why: op read op://kage/bot',
      'fail:secrets.json jevKey: its command failed or printed nothing. Run it in a terminal to see why: pass show kage/jev',
    ])
  })
  test('jev: silent when off, its line when it works, a fail when it exits non-zero', () => {
    assert.equal(jevLine({ status: 0, out: '' }), undefined)
    assert.deepEqual(jevLine({ status: 0, out: 'jevKey accepted' }), { kind: 'ok', text: 'jevKey accepted' })
    assert.deepEqual(jevLine({ status: 1, out: 'jev: bad' }), { kind: 'fail', text: 'jev: bad' })
    assert.deepEqual(jevLine({ status: 1, out: '' }), { kind: 'fail', text: 'jev: the check did not run' })
  })
  test('sandbox: sandbox-exec on a Mac, bubblewrap and socat on Linux', () => {
    assert.equal(sandboxLine({ on: false, platform: 'linux', sandboxExec: false, bwrap: false, socat: false }).kind, 'ok', 'off: a missing sandbox blocks nothing')
    assert.equal(sandboxLine({ on: true, platform: 'darwin', sandboxExec: true, bwrap: false, socat: false }).kind, 'ok')
    assert.equal(sandboxLine({ on: true, platform: 'darwin', sandboxExec: false, bwrap: true, socat: true }).kind, 'fail')
    assert.equal(sandboxLine({ on: true, platform: 'linux', sandboxExec: false, bwrap: true, socat: false }).kind, 'fail')
    assert.equal(sandboxLine({ on: true, platform: 'linux', sandboxExec: false, bwrap: true, socat: true }).kind, 'ok')
  })
  test('session keys: one ok line per key, with its name, host and header, and no value', () => {
    const lines = keyLines({ API_KEY: { host: 'api.example.test', header: 'x-api-key', value: 'fake-secret' } as never, TOKEN_B: { host: 'b.example.test' } })
    assert.equal(lines.length, 2)
    assert.match(lines[0]!.text, /API_KEY.*api\.example\.test.*x-api-key/)
    assert.match(lines[1]!.text, /TOKEN_B.*b\.example\.test.*authorization/)
    assert.ok(!lines.some(l => l.text.includes('fake-secret')))
    assert.deepEqual(keyLines(undefined), [])
  })
  test('ssm plugin: on the hub PATH is an ok, missing is a note that says what stops working', () => {
    assert.equal(pluginLine(true).kind, 'ok')
    const n = pluginLine(false)
    assert.equal(n.kind, 'note')
    assert.match(n.text, /session-manager-plugin/)
  })
  test('session: SDK must load; tmux plugin route needs plugin and org approval; dev route is a note', () => {
    assert.deepEqual(text(sessionLines({ runtime: 'sdk', sdkLoads: true })), ['ok:threads run on the Agent SDK, no prompts'])
    assert.equal(sessionLines({ runtime: undefined, sdkLoads: false })[0]!.kind, 'fail')
    assert.deepEqual(sessionLines({ runtime: 'tmux', route: 'plugin', plugin: true, orgApproved: false }).map(l => l.kind), ['ok', 'fail'])
    assert.deepEqual(sessionLines({ runtime: 'tmux', route: 'plugin', plugin: false, orgApproved: true }).map(l => l.kind), ['fail', 'ok'])
    assert.deepEqual(sessionLines({ runtime: 'tmux' }).map(l => l.kind), ['note'])
  })
  test('service: running, stopped, stale unit, old tmux, off', () => {
    const f = { name: 'kage', installed: true, running: true, stale: false, oldTmux: false }
    assert.deepEqual(text(serviceLines(f)), ['ok:the service keeps kage running'])
    assert.deepEqual(text(serviceLines({ ...f, running: false })), ['fail:the service is on but kage is stopped: kage start'])
    assert.deepEqual(text(serviceLines({ ...f, stale: true })), ['ok:the service keeps kage running', 'fail:the service unit still pins KAGE_CWD, so harness.cwd would not apply: kage service on'])
    assert.equal(serviceLines({ ...f, installed: false, oldTmux: true })[0]!.text, 'kage runs in tmux, which does not bring it back after a reboot or a kill: kage service on')
    assert.equal(serviceLines({ ...f, installed: false })[0]!.text, 'not running: kage start')
  })
  test('linger: only systemd without linger fails', () => {
    assert.equal(lingerLine({ kind: 'systemd', linger: 'no', user: 'u' })?.text, 'it starts only once you log in: sudo loginctl enable-linger u')
    assert.equal(lingerLine({ kind: 'systemd', linger: 'yes', user: 'u' }), undefined)
    assert.equal(lingerLine({ kind: 'launchd', linger: '', user: 'u' }), undefined)
  })
  test('boots: a missing file is zero boots (#90); planned starts say nothing, however many; crashes and unknown stops are named (#255)', () => {
    assert.deepEqual(bootNotes({ boots: undefined, now: 100_000, darwin: false }), [])
    const planned = [...Array.from({ length: 29 }, (_, i) => `${99_000 + i} update`), ...Array.from({ length: 33 }, (_, i) => `${99_100 + i} restart`), '10000 crash old'].join('\n')
    assert.deepEqual(bootNotes({ boots: planned, now: 100_000, darwin: false }), [])
    assert.deepEqual(text(bootNotes({ boots: '99001 crash TypeError: x is undefined\n99002 crash RangeError: too deep\n99003 unknown\n', now: 100_000, darwin: false })), [
      'note:the hub crashed 2 times in 24 h. The last one: RangeError: too deep. kage logs has the full error',
      'note:the hub stopped once in 24 h without saying why (killed, out of memory, or power lost). kage logs shows what ran before it',
    ])
    assert.deepEqual(text(bootNotes({ boots: undefined, now: 1, darwin: true })), ['note:with the lid closed this Mac sleeps, and Kage is offline until it wakes'])
  })
  test('slack: connected shows the status and version, else one FAIL', () => {
    assert.deepEqual(text(slackLines({ transport: 'socket', connected: true, status: 'connected 1 pid 2', version: 'abc (2026-01-01)' })), ['ok:connected to Slack by Socket Mode: connected 1 pid 2', 'ok:runs Kage abc (2026-01-01)'])
    assert.deepEqual(text(slackLines({ transport: 'socket', connected: false, status: '', version: 'unknown' })), ['fail:not connected to Slack yet: wait 20 s after start, or run kage logs to see why'])
  })
  test('slack over HTTP: the signing secret is saved and the public route reaches Kage, which refuses an unsigned request', () => {
    const url = 'https://hub.example.test:8443/slack'
    const http = { transport: 'http' as const, connected: true, status: 'connected 1 pid 2', version: 'abc', signing: true }
    assert.deepEqual(text(slackLines({ ...http, route: { url, answer: 401 } })), [`ok:Slack reaches Kage over HTTP at ${url}`, 'ok:runs Kage abc'])
    assert.deepEqual(text(slackLines({ ...http, route: { url, answer: 404 } })), [`fail:Slack's route ${url} answered 404, not Kage's signature check: run kage tunnel on, or fix slack.publicUrl`])
    assert.deepEqual(text(slackLines({ ...http, route: { url, answer: 'fetch failed' } })), [`fail:Slack's route ${url} did not answer (fetch failed): run kage tunnel on, or fix slack.publicUrl`])
    assert.deepEqual(text(slackLines({ ...http })), ['fail:Slack is set to HTTP, but no public route reaches Kage: run kage tunnel on, or set slack.publicUrl'])
    assert.deepEqual(text(slackLines({ ...http, signing: false, route: { url, answer: 401 } })), ['fail:Slack is set to HTTP, but its signing secret is not saved: run kage slack save'])
    assert.deepEqual(text(slackLines({ ...http, connected: false, route: { url, answer: 401 } })), ['fail:not connected to Slack yet: wait 20 s after start, or run kage logs to see why'])
  })
  test('auto-update: each reason in order, then ask origin, then the stable-tag cases', () => {
    const base = { off: false, git: true, branch: 'main', dirty: false }
    assert.equal((autoUpdateNote({ ...base, off: true }) as { text: string }).text, 'auto-update is off (autoUpdate is false)')
    assert.equal((autoUpdateNote({ ...base, git: false }) as { text: string }).text, 'no auto-update: not a git checkout. Rerun the install line to make it one')
    assert.equal((autoUpdateNote({ ...base, branch: 'x' }) as { text: string }).text, 'no auto-update: on branch x, not main')
    assert.equal((autoUpdateNote({ ...base, dirty: true }) as { text: string }).text, 'no auto-update: the checkout has uncommitted changes')
    assert.equal(autoUpdateNote(base), 'ask-origin')
    assert.equal((autoUpdateNote({ ...base, origin: 'failed' }) as { text: string }).text, 'auto-update cannot check origin: git ls-remote failed')
    assert.equal((autoUpdateNote({ ...base, origin: 'no-stable' }) as { text: string }).text, 'no auto-update: origin has no stable tag yet, so this install stays on its version')
    assert.equal(autoUpdateNote({ ...base, origin: 'stable' }), undefined)
    assert.match((autoUpdateNote({ ...base, origin: 'diverged' }) as { text: string }).text, /stuck: the stable tag is not on this checkout's history/)
  })
  test('chrome: connected only while the last poll is newer than the stale time the browser tools use (#528)', () => {
    assert.equal(chromeLine(1_000_000_000_000 - 59_000, 1_000_000_000, 60_000).kind, 'ok')
    assert.equal(chromeLine(1_000_000_000_000 - 61_000, 1_000_000_000, 60_000).kind, 'fail')
    assert.equal(chromeLine(0, 1_000_000_000, 60_000).kind, 'fail')
    assert.doesNotMatch((chromeLine(0, 1_000_000_000, 60_000) as { text: string }).text, /paste|prints a new one/)
  })
  test('chrome: names the version it runs, and fails when the folder holds a newer one', () => {
    const now = 1_000_000_000, seen = now * 1000
    assert.equal((chromeLine(seen, now, 60_000, '0.4.1', '0.4.1') as { text: string }).text, 'Chrome extension connected (v0.4.1)')
    const old = chromeLine(seen, now, 60_000, '0.4.0', '0.4.1') as { kind: string; text: string }
    assert.equal(old.kind, 'fail')
    assert.match(old.text, /runs v0\.4\.0.*v0\.4\.1.*chrome:\/\/extensions/)
    assert.equal(chromeLine(seen, now, 60_000, undefined, '0.4.1').kind, 'fail')
  })
  test('path note only when kage is not on PATH', () => {
    assert.equal(pathNote(true), undefined)
    assert.equal(pathNote(false)?.kind, 'note')
  })
  test('whatsapp: ok for a WORKING session, else FAIL with the fix', () => {
    const at = { url: 'http://127.0.0.1:3198', qr: '/kage/waha/qr.sh' }
    assert.deepEqual(whatsappLine({ reached: true, code: 200, status: 'WORKING' }, at), { kind: 'ok', text: 'WhatsApp bridge up, session WORKING' })
    const down = whatsappLine({ reached: false }, at)
    assert.equal(down.kind, 'fail')
    assert.match(down.text, /docker start kage-waha/)
  })
  test('owner channel: nothing for Slack, a note that cards stay in Slack for WhatsApp, a FAIL when WhatsApp is chosen but off (#423)', () => {
    assert.equal(ownerChannelLine(undefined, true), undefined)
    assert.equal(ownerChannelLine('slack', false), undefined)
    const on = ownerChannelLine('whatsapp', true)!
    assert.equal(on.kind, 'note')
    assert.match(on.text, /approval cards go to your WhatsApp/)
    const off = ownerChannelLine('whatsapp', false)!
    assert.equal(off.kind, 'fail')
    assert.match(off.text, /kage config set owner.channel slack/)
  })
})

describe('the hourly doctor in the hub (#153)', () => {
  const out = (...fails: string[]) => ['ok    tools: node 22.18+, claude', ...fails.map(f => `FAIL  ${f}`), 'note  dev route'].join('\n')
  test('a failure is told only once it failed on two checks in a row, with each line', () => {
    const first = doctorNews(out('token file: run chmod 600 x', 'plugin: run claude plugin install'), [], [])
    assert.equal(first.dm, undefined)
    const second = doctorNews(out('token file: run chmod 600 x', 'plugin: run claude plugin install'), [], first.failing)
    assert.deepEqual(second.stable, ['token file: run chmod 600 x', 'plugin: run claude plugin install'])
    assert.match(second.dm!, /2 problems/)
    assert.match(second.dm!, /token file: run chmod 600 x/)
    assert.match(second.dm!, /plugin: run claude plugin install/)
  })
  test('a line that flips between checks is never told', () => {
    assert.equal(doctorNews(out('slack: not connected'), [], []).dm, undefined)
    assert.equal(doctorNews(out(), [], ['slack: not connected']).dm, undefined)
  })
  test('the same failures again say nothing, in any order; a change says it again', () => {
    assert.equal(doctorNews(out('b', 'a'), ['a', 'b'], ['a', 'b']).dm, undefined)
    assert.match(doctorNews(out('a', 'c'), ['a', 'b'], ['a', 'c']).dm!, /2 problems[\s\S]*c/)
  })
  test('all good after a told failure says so once, and all good after all good says nothing', () => {
    assert.equal(doctorNews(out(), ['a'], []).dm, "Kage's hourly check is all good again.")
    assert.equal(doctorNews(out(), [], []).dm, undefined)
  })
  test('a doctor that printed nothing is itself a failure', () => {
    assert.deepEqual(doctorNews('', [], []).failing, ['the doctor printed nothing, so it did not run'])
  })
  test('a failing line that holds a secret is told without it', () => {
    const line = 'secrets.json slack.bot: its command failed or printed nothing. Run it in a terminal to see why: echo xoxb-1234567890-abcdefghij'
    const n = doctorNews(out(line), [], [doctorNews(out(line), [], []).failing[0]!])
    assert.equal(n.dm!.includes('xoxb'), false)
    assert.match(n.dm!, /secrets\.json slack\.bot: its line holds a Slack token, so run kage doctor in a terminal to see it/)
  })
})

describe('an unknown doctor failure becomes a bug report (#153)', () => {
  test('a check that threw names its group and its error, scrubbed of paths and names', () => {
    const r = doctorBug('slack: the check did not run (ENOENT: no such file, open /Users/sam/.config/kage/slack-status)')!
    assert.equal(r.kind, 'bug')
    assert.equal(r.title, 'kage doctor: the slack check did not run')
    assert.match(r.what, /ENOENT/)
    assert.equal(r.what.includes('/Users/sam'), false)
  })
  test('the public bug body never carries the error message, only its code', () => {
    const r = doctorBug('browser: the check did not run (fetch https://x.io/?token=abc123secret failed for Acme Corp at /root/kage/src/x.ts:12)')!
    assert.equal(/abc123secret|Acme|\/root|x\.io/.test(JSON.stringify(r)), false)
    assert.match(r.what, /threw an error\./)
  })
  test('a word in capitals that is not a known error code is not posted', () => {
    assert.match(doctorBug('slack: the check did not run (ACME_CORP unreachable)')!.what, /threw an error\./)
    assert.match(doctorBug('slack: the check did not run (ECONNREFUSED 10.0.0.1:443)')!.what, /threw an ECONNREFUSED error\./)
  })
  test('a doctor that timed out or printed nothing is a bug too, and a known fix line is not', () => {
    assert.equal(doctorBug('the doctor took over 120 s, so some checks did not finish')!.title, 'kage doctor: a run took over its time limit')
    assert.equal(doctorBug('the doctor printed nothing, so it did not run')!.title, 'kage doctor: a run printed nothing')
    assert.equal(doctorBug('token file: run chmod 600 /x'), undefined)
    assert.equal(doctorBug('not running: kage start'), undefined)
    assert.equal(doctorBug('plugin: run claude plugin install kage@kage'), undefined)
  })
})

describe('fixes the hub applies by itself (#153)', () => {
  test('a token file anyone can read carries its own chmod fix', () => {
    const [l] = tokenLines({ hasSettings: true, dir: '/k', file: '/k/secrets.json', mode: '644', slack: { app: true, user: true, bot: true } })
    assert.deepEqual(l!.fix, [['chmod', '600', '/k/secrets.json']])
  })
  test('a token file that is a symlink carries no fix, so the hub never changes the file it points to', () => {
    const [l] = tokenLines({ hasSettings: true, dir: '/k', file: '/k/secrets.json', mode: '644', link: true, slack: { app: true, user: true, bot: true } })
    assert.equal(l!.kind, 'fail')
    assert.equal(l!.fix, undefined)
  })
  test('a missing plugin is a fix for the person, not the hub', () => {
    const [plugin] = sessionLines({ root: '/r', runtime: 'tmux', route: 'plugin', plugin: false, orgApproved: false })
    assert.equal(plugin!.fix, undefined)
  })
  test('a fix that runs becomes a fixed line, a fix that fails stays FAIL, and lines without a fix are untouched', async () => {
    const ran: string[] = []
    const out = await applyFixes([
      { kind: 'fail', text: 'token file: run chmod 600 /k/s', fix: [['chmod', '600', '/k/s']] },
      { kind: 'fail', text: 'plugin: run x', fix: [['a'], ['b'], ['c']] },
      { kind: 'fail', text: 'org approval missing' },
      { kind: 'ok', text: 'tools' },
    ], async argv => { ran.push(argv.join(' ')); return argv[0] !== 'b' })
    assert.deepEqual(out.map(render), ['fixed token file: run chmod 600 /k/s', 'FAIL  plugin: run x', 'FAIL  org approval missing', 'ok    tools'])
    assert.deepEqual(ran, ['chmod 600 /k/s', 'a', 'b'], 'a step after a failed one never runs')
  })
  test('a fix that did not stick shows as FAIL on the check that follows, so the owner hears of it', () => {
    const fixed: Line[] = [{ kind: 'fixed', text: 'token file: run chmod 600 /k/s' }, { kind: 'fixed', text: 'other: run y' }, { kind: 'ok', text: 'tools' }]
    const again: Line[] = [{ kind: 'fail', text: 'token file: run chmod 600 /k/s' }, { kind: 'ok', text: 'tools' }]
    assert.deepEqual(stillFixed(fixed, again).map(render), ['FAIL  token file: run chmod 600 /k/s', 'ok    tools', 'fixed other: run y'])
  })
  test('a fixed line does not fail the report', () => {
    assert.equal(report([{ kind: 'fixed', text: 'x' }], 'kage').ok, true)
  })
})

describe('which runner and model each job uses (#283)', () => {
  test('counts jobs and kagelets per model, most first, with the default named', () => {
    const lines = runnerLines({ opencode: false, jobs: [{ model: 'haiku' }, {}, { model: 'haiku' }, {}, {}], kagelets: [{ model: 'sonnet' }] })
    assert.deepEqual(lines.map(render), [
      'ok    runners: claude (every job runs on it). opencode is not installed',
      'ok    scheduled jobs by model: default 3, haiku 2',
      'ok    kagelets by model: sonnet 1',
    ])
  })
  test('says when opencode is installed, and leaves out a kind with no jobs', () => {
    assert.deepEqual(runnerLines({ opencode: true, jobs: [], kagelets: [] }).map(render), ['ok    runners: claude (every job runs on it). opencode is installed, and no job uses it yet'])
  })
})

test('repeatedFailures counts error codes and failed tool steps for the day, and keeps each kind at or past the limit, most first', () => {
  const ev = (kind: string, detail: string) => ({ kind, detail })
  const day = [
    ev('error', 'meetbot_unreachable'), ev('tool', 'computer_act press failed'), ev('error', 'meetbot_unreachable'), ev('tool', 'computer_act press ok'),
    ev('error', 'hub_job'), ev('error', 'meetbot_unreachable'), ev('tool', 'computer_act press failed'), ev('error', 'meetbot_unreachable'), ev('doctor', 'doctor failing=0 told=0'),
  ]
  assert.deepEqual(repeatedFailures(day, 2), [{ kind: 'meetbot_unreachable', count: 4 }, { kind: 'computer_act press failed', count: 2 }])
  assert.deepEqual(repeatedFailures(day, 5), [])
})

test('failureNews tells each repeated kind once a day with its count, and starts over the next day', () => {
  const first = failureNews([{ kind: 'meetbot_unreachable', count: 3 }], { day: '2026-11-24', told: [] }, '2026-11-24')
  assert.equal(first.dm, "Kage hit the same failure again and again today. kage logs shows each one:\n• meetbot_unreachable: 3 times")
  assert.deepEqual(first.told, { day: '2026-11-24', told: ['meetbot_unreachable'] })
  const again = failureNews([{ kind: 'meetbot_unreachable', count: 5 }, { kind: 'hub_job', count: 3 }], first.told, '2026-11-24')
  assert.equal(again.dm, "Kage hit the same failure again and again today. kage logs shows each one:\n• hub_job: 3 times")
  assert.equal(failureNews([{ kind: 'meetbot_unreachable', count: 5 }, { kind: 'hub_job', count: 3 }], again.told, '2026-11-24').dm, undefined)
  assert.match(failureNews([{ kind: 'meetbot_unreachable', count: 3 }], again.told, '2026-11-25').dm!, /meetbot_unreachable: 3 times/)
})

test('failureNews names when each failure happened and its last log line, so the owner need not open kage logs (#775)', () => {
  const seen = { probe_failed: { at: ['09:10', '10:15', '11:20'], last: 'job-a1 exit 1 psql: CalledProcessError' } }
  const n = failureNews([{ kind: 'probe_failed', count: 3 }, { kind: 'hub_job', count: 3 }], { day: '', told: [] }, '2026-11-24', seen)
  assert.equal(n.dm, [
    'Kage hit the same failure again and again today. kage logs shows each one:',
    '• probe_failed: 3 times, last at 09:10, 10:15, 11:20. Last error: job-a1 exit 1 psql: CalledProcessError',
    '• hub_job: 3 times',
  ].join('\n'))
})

test('a failure whose last line holds a secret shows its kind, never the line (#775)', () => {
  const seen = { probe_failed: { at: ['09:10'], last: 'job-a1 psql password=hunter2hunter2 refused' } }
  const n = failureNews([{ kind: 'probe_failed', count: 3 }], { day: '', told: [] }, '2026-11-24', seen)
  assert.doesNotMatch(n.dm!, /hunter2/)
  assert.match(n.dm!, /probe_failed: 3 times, last at 09:10\. Its last line holds a .+, so run kage logs to see it/)
})

test('a long last line is cut to 200 characters only after the secret check, so a secret at the cut is still caught (#775)', () => {
  const dm = (last: string) => failureNews([{ kind: 'hub_job', count: 3 }], { day: '', told: [] }, '2026-11-24', { hub_job: { at: ['09:10'], last } }).dm!
  assert.equal(dm('x'.repeat(300)).split('Last error: ')[1], 'x'.repeat(200))
  assert.doesNotMatch(dm(`${'x'.repeat(190)} password=abcdefghijkl1234`), /passwor/)
})

test('a Slack outage produces one connection warning and no advice to replace credentials', () => {
  const result = tokenLines({ hasSettings: true, dir: '/c', mode: '600', slack: { app: 'unavailable', user: 'unavailable', bot: true } })
  assert.equal(result.filter(l => l.kind === 'fail').length, 1)
  assert.doesNotMatch(JSON.stringify(result), /slack save|rejected/)
})
