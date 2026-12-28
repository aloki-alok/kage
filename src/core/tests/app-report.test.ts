import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appLines, readReport } from '../app-report.ts'
import type { Line } from '../doctor.ts'
import { namesTerminal } from '../terminal-words.ts'

const report = (lines: Line[], ok = false) => readReport('check', { ok, late: false, out: `noise\n${appLines(lines)}\n` })

test('a check says what is fine, what is wrong in plain words, and the button that fixes it', () => {
  const got = report([
    { kind: 'ok', text: 'connected to Slack by Socket Mode: connected' },
    { kind: 'fail', text: 'not running: kage start', app: { say: 'Kage is not running.', fix: { run: 'start' } } },
    { kind: 'note', text: 'auto-update is off (autoUpdate is false)' },
  ])
  assert.equal(got.ok, false)
  assert.equal(got.summary, '2 things need attention.')
  assert.deepEqual(got.fine, ['connected to Slack by Socket Mode: connected'])
  assert.deepEqual(got.problems, [
    { say: 'Kage is not running.', tone: 'bad', fix: { run: 'start' }, details: 'not running: kage start' },
    { say: 'auto-update is off (autoUpdate is false)', tone: 'todo' },
  ])
})

test('a line the app has no words for never shows a command: plain words, and the line only in the details', () => {
  const [problem] = report([{ kind: 'fail', text: 'something new broke: run sudo apt install thing' }]).problems
  assert.equal(namesTerminal(problem!.say), false)
  assert.equal(problem!.details, 'something new broke: run sudo apt install thing')
})

test('a fine line that names a command or a path is left out', () => {
  assert.deepEqual(report([{ kind: 'ok', text: 'token file /Users/someone/x is private' }], true).fine, [])
})

test('the details never carry a secret', () => {
  const secret = `xoxb-${'1234567890'}-abcdefghij`
  const got = report([{ kind: 'fail', text: `bad token ${secret}` }])
  assert.equal(JSON.stringify(got).includes(secret), false)
})

test('a command with no lines of its own keeps its commands out of what is shown', () => {
  const failed = readReport('update', { ok: false, late: false, out: '◆ Installing failed. Run npm ci in /Users/someone/kage, then kage start.\n' })
  assert.equal(failed.summary, 'Kage could not do that. Try again.')
  assert.deepEqual(failed.problems[0]!.fix, { run: 'check' })
  assert.match(failed.problems[0]!.details!, /npm ci/)
  const done = readReport('update', { ok: true, late: false, out: "✦ I'm already on the newest version.\nStart me: kage start\n" })
  assert.deepEqual([done.ok, done.fine], [true, ["I'm already on the newest version."]])
})

test('a check that only found things to do counts them, and never says everything is working above a list', () => {
  const todo = (text: string): Line => ({ kind: 'note', text })
  assert.deepEqual([report([todo('Add a phone number.')], true).ok, report([todo('Add a phone number.')], true).summary], [true, 'Kage works. 1 thing is worth a look.'])
  assert.equal(report([todo('One.'), todo('Two.')], true).summary, 'Kage works. 2 things are worth a look.')
  assert.equal(report([{ kind: 'fail', text: 'Broken.' }, todo('One.')]).summary, '2 things need attention.')
  assert.equal(report([{ kind: 'ok', text: 'Fine.' }], true).summary, 'Everything is working.')
})
