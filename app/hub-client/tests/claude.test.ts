import { test } from 'node:test'
import assert from 'node:assert/strict'
import { claudeSignIn } from '../claude.ts'
import type { AppReport, AppRun } from '../run.ts'

const signedIn: AppReport = { ok: true, summary: 'You are signed in to Claude.', fine: [], problems: [] }
const signedOut: AppReport = { ok: false, summary: 'You are not signed in to Claude.', fine: [], problems: [{ say: 'Sign in.', tone: 'todo', fix: { run: 'claude-sign-in' } }] }
const cannotTell: AppReport = { ok: false, summary: 'Kage could not check.', fine: [], problems: [] }

function fake(o: { online?: boolean; status?: AppReport } = {}) {
  const ran: AppRun[] = []
  const at = { status: o.status ?? signedOut, online: o.online ?? true, end: (_: AppReport) => {} }
  const claude = claudeSignIn({
    online: () => at.online,
    run: run => {
      ran.push(run)
      if (run === 'claude-status') return Promise.resolve(at.status)
      if (run === 'claude-sign-in') return new Promise<AppReport>(done => { at.end = done })
      return Promise.resolve(signedIn)
    },
  })
  return { claude, ran, at }
}

test('a person already signed in is seen as signed in, and no sign-in starts', async () => {
  const { claude, ran } = fake({ status: signedIn })
  assert.equal(claude.state(), 'checking')
  await claude.check()
  assert.equal(claude.state(), 'in')
  assert.deepEqual(ran, ['claude-status'])
})

test('a signed-out person waits while the browser is open, and is signed in when the program ends well', async () => {
  const { claude, at } = fake()
  await claude.check()
  assert.equal(claude.state(), 'out')
  const done = claude.start()
  assert.equal(claude.state(), 'waiting')
  await claude.check()
  assert.equal(claude.state(), 'waiting')
  at.end(signedIn)
  await done
  assert.equal(claude.state(), 'in')
})

test('a sign-in that ends badly says it failed, and a later check does not hide that', async () => {
  const { claude, at } = fake()
  const done = claude.start()
  at.end(cannotTell)
  await done
  assert.equal(claude.state(), 'failed')
  await claude.check()
  assert.equal(claude.state(), 'failed')
})

test('after the browser is closed, cancel stops the program and its late end changes nothing', async () => {
  const { claude, ran, at } = fake()
  const done = claude.start()
  claude.cancel()
  assert.equal(claude.state(), 'out')
  assert.equal(ran.at(-1), 'claude-sign-in-cancel')
  at.end(cannotTell)
  await done
  assert.equal(claude.state(), 'out')
})

test('with no internet no sign-in starts, and the next check shows the button again once back online', async () => {
  const { claude, ran, at } = fake({ online: false })
  await claude.start()
  assert.equal(claude.state(), 'offline')
  assert.deepEqual(ran, [])
  at.online = true
  await claude.check()
  assert.equal(claude.state(), 'out')
})

test('a sign-in finished another way is noticed while waiting, and the waiting program is stopped', async () => {
  const { claude, ran, at } = fake()
  const done = claude.start()
  at.status = signedIn
  await claude.check()
  assert.equal(claude.state(), 'in')
  assert.equal(ran.at(-1), 'claude-sign-in-cancel')
  at.end(cannotTell)
  await done
  assert.equal(claude.state(), 'in')
})

test('when Claude cannot be asked, nobody is told they are signed out', async () => {
  const { claude } = fake({ status: cannotTell })
  await claude.check()
  assert.equal(claude.state(), 'unknown')
})

test('a signed-out person with no internet is told so before pressing anything', async () => {
  const { claude } = fake({ online: false })
  await claude.check()
  assert.equal(claude.state(), 'offline')
})

test('a status check that answers after the sign-in ended does not sign the person out again', async () => {
  let answer = (_: AppReport) => {}, end = (_: AppReport) => {}, held = false
  const claude = claudeSignIn({
    online: () => true,
    run: run => {
      if (run === 'claude-sign-in') return new Promise<AppReport>(done => { end = done })
      if (run !== 'claude-status') return Promise.resolve(signedIn)
      return held ? new Promise<AppReport>(done => { answer = done }) : Promise.resolve(signedOut)
    },
  })
  await claude.check()
  const signing = claude.start()
  held = true
  const checking = claude.check()
  end(signedIn)
  await signing
  answer(signedOut)
  await checking
  assert.equal(claude.state(), 'in')
})

test('trying again after a check that could not tell says it is checking, then says what it found', async () => {
  const { claude, at } = fake({ status: cannotTell })
  await claude.check()
  assert.equal(claude.state(), 'unknown')
  const again = claude.recheck()
  assert.equal(claude.state(), 'checking')
  await again
  assert.equal(claude.state(), 'unknown')
  at.status = signedIn
  await claude.recheck()
  assert.equal(claude.state(), 'in')
})
