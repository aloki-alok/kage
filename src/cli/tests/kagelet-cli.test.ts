import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Dispatcher } from '../../core/sessions.ts'
import type { ToSession } from '../../runtime/protocol.ts'
import { openLedgers } from '../../runtime/ledger.ts'
import { kageletManager } from '../../runtime/kagelets/manager.ts'
import { listenForSessions } from '../../runtime/session-link.ts'
import { openStore } from '../../runtime/store.ts'

const KEY = 'f6'.repeat(32)
const SETUP = new URL('../../../setup.sh', import.meta.url).pathname
const LINK = 'https://test.slack.com/archives/CTEST1/p1700000000123456'
const file = (paused: boolean) => `---\nthread: ${LINK}\nschedule: 0 9 * * *\ntools: WebFetch\n${paused ? 'paused: yes\n' : ''}---\nCheck the status page.\n`

function world(t: { after: (f: () => void) => void }) {
  const home = mkdtempSync(join(tmpdir(), 'kage-kagelet-home-'))
  const dir = join(home, '.config', 'kage')
  mkdirSync(join(dir, 'kagelets'), { recursive: true })
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ version: 1 }))
  writeFileSync(join(dir, 'owner.key'), KEY, { mode: 0o600 })
  openLedgers(dir).close()
  const store = openStore(join(dir, 'kage.db'))
  const ran: string[] = []
  const kagelets = join(dir, 'kagelets')
  const manager = kageletManager({ hide: (s: string) => s, dir: kagelets, max: 10, ledgers: { events: () => [], text: () => '', add: () => {} }, sync: () => {}, runNow: id => { ran.push(id); return undefined }, store, log: () => {} })
  const d = new Dispatcher<ToSession>({ start: () => {}, stop: () => {}, lastActivity: () => 0, busy: () => false }, { max: 2, idleMs: 9e9, connectMs: 9e9, evictMs: 0, stale: () => false, onHeld: () => {}, newId: () => 'x' })
  const hub = listenForSessions(join(dir, 'router.sock'), d, {
    ownerKey: KEY, mail: () => {}, wa: () => {}, voice: () => {}, sms: () => {}, gh: () => {}, failed: () => {}, schedules: { add: () => undefined, remove: () => {} },
    kagelet: (action, name) => Promise.resolve(action === 'run' || action === 'archive' || action === 'restore' ? manager.act(action, name, Date.now()) : action === 'unhold' ? 'no holds' : manager.manage({ action, name }, Date.now())),
  })
  t.after(() => { hub.close(); store.close?.() })
  return {
    kagelets, ran,
    put: (name: string, paused: boolean) => { mkdirSync(join(kagelets, name), { recursive: true }); writeFileSync(join(kagelets, name, 'job.md'), file(paused)) },
    listening: () => new Promise(r => hub.listening ? r(undefined) : hub.once('listening', r)),
    kage: (args: string[]) => new Promise<{ status: number | null; stdout: string; stderr: string }>(res => {
      const c = spawn('bash', [SETUP, ...args], { env: { ...process.env, HOME: home, KAGE_ENV: join(dir, 'env'), NO_COLOR: '1', KAGE_CLAUDE: '' } })
      let stdout = '', stderr = ''
      c.stdout.on('data', b => { stdout += b })
      c.stderr.on('data', b => { stderr += b })
      c.on('close', status => res({ status, stdout, stderr }))
      c.stdin.end()
    }),
  }
}

const names = async (w: ReturnType<typeof world>, ...flags: string[]) => (JSON.parse((await w.kage(['kagelet', 'list', '--json', ...flags])).stdout) as { name: string; state: string; archived?: number }[])

test('kage kagelet run refuses a paused kagelet with exit 1 and runs a live one', async t => {
  const w = world(t)
  w.put('triage', true)
  w.put('digest', false)
  await w.listening()
  const no = await w.kage(['kagelet', 'run', 'triage'])
  assert.equal(no.status, 1)
  assert.match(no.stderr, /triage does not run now: it is paused/)
  assert.deepEqual(w.ran, [])
  const yes = await w.kage(['kagelet', 'run', 'digest'])
  assert.equal(yes.status, 0, yes.stderr)
  assert.deepEqual(w.ran, ['kagelet-digest'])
  assert.equal((await w.kage(['kagelet', 'run', 'nope'])).status, 1)
})

test('kagelet archive hides it from the list and keeps the file, and restore brings it back paused', async t => {
  const w = world(t)
  w.put('digest', false)
  await w.listening()
  const a = await w.kage(['kagelet', 'archive', 'digest'])
  assert.equal(a.status, 0, a.stderr)
  assert.deepEqual(await names(w), [])
  const gone = (await names(w, '--archived'))[0]!
  assert.deepEqual([gone.name, gone.state, typeof gone.archived], ['digest', 'paused', 'number'])
  assert.equal(existsSync(join(w.kagelets, 'digest', 'job.md')), true)
  const run = await w.kage(['kagelet', 'run', 'digest'])
  assert.equal(run.status, 1)
  assert.match(run.stderr, /archived/)
  const resume = await w.kage(['kagelet', 'resume', 'digest'])
  assert.equal(resume.status, 1)
  assert.match(readFileSync(join(w.kagelets, 'digest', 'job.md'), 'utf8'), /^paused: yes$/m)
  assert.equal((await w.kage(['kagelet', 'restore', 'digest'])).status, 0)
  assert.deepEqual((await names(w)).map(r => [r.name, r.state]), [['digest', 'paused']])
  assert.equal((await w.kage(['kagelet', 'resume', 'digest'])).status, 0)
  assert.deepEqual((await names(w)).map(r => [r.name, r.state]), [['digest', 'runs']])
  assert.equal((await w.kage(['kagelet', 'archive', 'nope'])).status, 1)
})
