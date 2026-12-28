import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openStore } from '../store.ts'
import { openLedgers, runEvents } from '../ledger.ts'
import { hubSteps } from '../step-gate.ts'
import { grantRefusal } from '../../core/kagelets/kagelet.ts'
import { kageletsDir, writeJob } from '../kagelets/files.ts'
import { hubKagelets } from '../../hub/kagelets.ts'
import { ownerCommands } from '../../hub/owner-commands.ts'
import { permissionHub } from '../permissions.ts'
import { actionFields } from '../../core/app-contract.ts'
import { parseSessionKey } from '../../core/conversations.ts'

const LINK = 'https://test.slack.com/archives/CTEST1/p1700000000123456'
const LANE = 'CTEST1:1700000000.123456#side-kagelet-posts'
const WHO = 'UTEST0001'

type ClaudeRule = { rule: string; file: string }
type Config = { shared?: string[]; teammateDb?: string[]; claude?: ClaudeRule[]; trusted?: string[]; apps?: string[] }

function setup(config: Config = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'kage-perm-'))
  writeJob(kageletsDir(dir), 'posts', `---\nthread: ${LINK}\nschedule: 0 9 * * *\ntools: WebSearch\nby: owner\n---\nDeploy staging.\n`)
  const ledgers = openLedgers(dir), store = openStore(':memory:')
  const kag = hubKagelets({ hide: (s: string) => s, dir, kl: {}, mem: { own: join(dir, 'm1'), owner: join(dir, 'm2') }, store, ledgers,
    runs: runEvents(ledgers, () => 't1'), title: 'Kage', notify: async () => true, startError: () => undefined, hasSdk: () => true, runNow: () => undefined, toSession: () => 'sent', lanes: { busy: () => false, last: () => 0, cut: () => {} },
    idle: () => true, paused: () => undefined, tripwires: () => ({}) })
  kag.sync(Date.now())
  const dropped: string[] = []
  const commands = ownerCommands({ store, dropRelay: (k: string) => dropped.push(k) } as unknown as Parameters<typeof ownerCommands>[0])
  const hub = permissionHub({ store, kagelets: kag, relay: commands.relay, placeOf: () => '#ops', config: () => ({ shared: [], teammateDb: [], claude: [], trusted: [], apps: [], github: [], ...config }) })
  const write = (name: string, tools: string, head = '') => writeJob(kageletsDir(dir), name, `---\nthread: ${LINK}\nschedule: 0 9 * * *\ntools: ${tools}\n${head}---\nDeploy staging.\n`)
  const job = (name = 'posts') => readFileSync(join(kageletsDir(dir), name, 'job.md'), 'utf8')
  return { dir, store, ledgers, kag, hub, commands, dropped, write, job }
}

test('a standing yes to a step stops clearing it as soon as it is removed', async () => {
  const s = setup()
  const id = s.store.addTrustLine({ who: WHO, kind: 'step', reach: 'script.sh@0123456789ab', answer: 'yes', once: false, link: 'kage trust add' }, 5)
  s.store.addTrustLine({ who: WHO, kind: 'step', reach: 'other@0123456789ab', answer: 'yes', once: true, link: '' }, 5)
  s.store.addTrustLine({ who: WHO, kind: 'prod-read', reach: 'orders', answer: 'no', once: false, link: '' }, 5)
  assert.deepEqual(s.hub.list().map(p => p.id), [`trust:${id}`])
  const gate = async (run: string) => {
    const g = hubSteps({ mode: () => 'on', lines: () => s.store.trustLines(), home: s.dir, ledgers: s.ledgers })
    g.started(`K:${run}`, run, "cat > notes.md <<'EOF'\nhello\nEOF", WHO)
    return g.allow(`K:${run}`)
  }
  const asked = await gate('first')
  assert.equal(asked.ok, false)
  const pinned = !asked.ok && /reach "([^"]+)"/.exec(asked.why)![1]!
  const kept = s.store.addTrustLine({ who: WHO, kind: 'step', reach: pinned as string, answer: 'yes', once: false, link: LINK }, 9)
  assert.deepEqual(await gate('second'), { ok: true })
  assert.equal((await s.hub.remove(`trust:${kept}`)).ok, true)
  assert.equal((await gate('third')).ok, false)
  assert.equal((await s.hub.remove(`trust:${kept}`)).ok, false)
})

test('a removed Always allow of a kagelet command refuses the very next call', async () => {
  const s = setup()
  writeJob(kageletsDir(s.dir), 'posts', s.job().replace('tools: WebSearch', 'tools: all'))
  s.kag.sync(Date.now())
  const command = 'kubectl apply -f staging/web.yaml'
  const refused = () => grantRefusal('Bash', s.kag.grantOf(LANE)!, { command }, s.kag.allowOf(LANE))
  assert.ok(refused())
  s.kag.alwaysAllow(LANE, 'Bash', { command })
  s.kag.sync(Date.now())
  assert.equal(refused(), undefined)
  const row = s.hub.list().find(p => p.what === `posts can run ${command}`)!
  assert.ok(row.at)
  assert.equal((await s.hub.remove(row.id)).ok, true)
  assert.ok(refused())
  assert.doesNotMatch(s.job(), /allow:/)
  assert.deepEqual(s.hub.list().map(p => p.id), ['tool:all'])
})

test('a removed standing approval takes the tool from a kagelet that held it by it', async () => {
  const s = setup()
  writeJob(kageletsDir(s.dir), 'posts', s.job().replace('tools: WebSearch', 'tools: WebSearch, mcp__x__post\nstanding: mcp__x__post'))
  s.store.save('standing-approvals', { mcp__x__post: 7 })
  s.kag.sync(Date.now())
  assert.ok(s.kag.grantOf(LANE)!.includes('mcp__x__post'))
  assert.deepEqual(s.hub.list().map(p => [p.id, p.at]), [['tool:mcp__x__post', 7]])
  assert.equal((await s.hub.remove('tool:mcp__x__post')).ok, true)
  assert.ok(!s.kag.grantOf(LANE)!.includes('mcp__x__post'))
  assert.deepEqual(s.hub.list(), [])
})

test('a removed relay listing refuses the next connection and cuts the open one', async () => {
  const s = setup()
  const key = 'CTEST1:1700000000.123456'
  s.store.setRelayAllow(key, true)
  assert.equal(s.store.relayOk(key), true)
  assert.equal((await s.hub.remove(`relay:${key}`)).ok, true)
  assert.equal(s.store.relayOk(key), false)
  assert.deepEqual(s.dropped, [key])
})

test('grants set in a settings file are listed with where to change them, and cannot be removed here', async () => {
  const s = setup({ shared: ['mcp__x__read'], teammateDb: ['orders'], claude: [{ rule: 'Bash(npm test)', file: 'your Claude Code settings.json' }] })
  const rows = s.hub.list()
  assert.deepEqual(rows.map(p => [p.what, p.source, p.config]), [
    ['Teammates’ tasks can use X: read', 'Set in config.json, sharedTools', true],
    ['Teammates’ tasks can read the orders database', 'Set in config.json, dbRead.teammateRoutes', true],
    ['Claude Code runs Bash(npm test) without asking', 'Set in your Claude Code settings.json, permissions.allow', true],
  ])
  for (const row of rows) assert.equal((await s.hub.remove(row.id)).ok, false)
})

test('after a tool is removed no kagelet holds it, also the one that got it on its own card', async () => {
  const s = setup()
  s.write('posts', 'WebSearch, mcp__x__post')
  s.write('watch', 'mcp__x__post', 'standing: mcp__x__post\n')
  s.store.save('standing-approvals', { mcp__x__post: 7 })
  s.kag.sync(Date.now())
  assert.deepEqual(s.hub.list().map(p => p.id), ['tool:mcp__x__post'])
  assert.equal((await s.hub.remove('tool:mcp__x__post')).ok, true)
  for (const name of ['posts', 'watch']) assert.ok(!s.kag.grantOf(LANE.replace('posts', name))!.includes('mcp__x__post'), name)
  assert.ok(s.kag.grantOf(LANE)!.includes('WebSearch'))
  assert.deepEqual(s.hub.list(), [])
})

const OTHER = 'UTEST0002'

function full() {
  const s = setup({
    shared: ['mcp__x__read'], teammateDb: ['orders'], claude: [{ rule: 'Bash(npm test)', file: '.claude/settings.local.json' }],
    trusted: [WHO], apps: ['UTESTAPP1:UTEST0009'],
  })
  s.store.addTrustLine({ who: WHO, kind: 'prod-read', reach: 'orders', answer: 'yes', once: false, link: '' }, 5)
  s.store.addTrustLine({ who: WHO, kind: 'prod-read', reach: 'invoices', answer: 'yes', once: false, link: '' }, 5)
  s.write('posts', 'all, mcp__x__post, db_read', `by: kage\nallow: make ship\nallow: make build\npeople: ${WHO}, ${OTHER}\nowners: ${OTHER}\nobjective: fewer\nmeasure: ./count.sh\ntarget: <= 1\n`)
  s.write('watch', 'mcp__y__send', 'standing: mcp__y__send\nobjective: more\nmeasure: ./mine.sh\ntarget: >= 1\n')
  s.store.save('standing-approvals', { mcp__y__send: 7, mcp__z__gone: 8 })
  s.store.save('db-read-commands', { posts: 'read-orders' })
  s.kag.measures.approve('posts', './count.sh')
  s.kag.measures.approve('watch', './mine.sh')
  s.kag.jobGoals.approve('job-1', './jobs.sh')
  s.store.setRelayAllow('CTEST1', true)
  s.store.setRelayAllow('CTEST2', true)
  s.kag.sync(Date.now())
  return s
}

test('every kind of standing permission is listed', () => {
  const rows = full().hub.list()
  assert.deepEqual(rows.map(p => [p.what, p.who, !!p.config]).sort(), [
    ['#ops can open server connections', undefined, false],
    ['#ops can open server connections', undefined, false],
    ['Automations can use Y: send without asking', undefined, false],
    ['Automations can use Z: gone without asking', undefined, false],
    ['Can ask posts to run', WHO, false],
    ['Can ask posts to run', OTHER, false],
    ['Owns posts', OTHER, false],
    ['Read production: invoices', WHO, false],
    ['Read production: orders', WHO, false],
    ['Trusted app UTESTAPP1:UTEST0009 can give Kage tasks', undefined, true],
    ['Trusted teammate', WHO, true],
    ['Teammates’ tasks can use X: read', undefined, true],
    ['Teammates’ tasks can read the orders database', undefined, true],
    ['Claude Code runs Bash(npm test) without asking', undefined, true],
    ['posts can use any built-in tool, the shell included, without asking', undefined, false],
    ['posts can use X: post without asking', undefined, false],
    ['posts can read the database', undefined, false],
    ['posts can run make ship', undefined, false],
    ['posts can run make build', undefined, false],
    ['posts runs ./count.sh on a schedule', undefined, false],
    ['watch runs ./mine.sh on a schedule', undefined, true],
    ['Job job-1 runs ./jobs.sh on a schedule', undefined, false],
  ].sort())
})

test('removing one permission of any kind keeps every other one', async () => {
  const ids = full().hub.list().filter(p => !p.config).map(p => p.id)
  assert.equal(ids.length, 16)
  for (const id of ids) {
    const s = full()
    const before = s.hub.list().map(p => p.id)
    assert.deepEqual(await s.hub.remove(id), { ok: true }, id)
    assert.deepEqual(s.hub.list().map(p => p.id), before.filter(x => x !== id), id)
  }
})

test('a removed database read also drops the read command of the kagelet', async () => {
  const s = full()
  assert.equal((await s.hub.remove('tool:db_read')).ok, true)
  assert.ok(!s.kag.grantOf(LANE)!.includes('db_read'))
  assert.deepEqual(s.store.load('db-read-commands') ?? {}, {})
})

test('a very long allowed command can still be removed from the app', async () => {
  const s = setup()
  s.write('posts', 'all')
  s.kag.sync(Date.now())
  s.kag.alwaysAllow(LANE, 'Bash', { command: `kubectl apply -f ${'a'.repeat(700)}.yaml` })
  s.kag.sync(Date.now())
  const row = s.hub.list().find(p => p.what.startsWith('posts can run'))!
  assert.ok(actionFields('permission-remove', { id: row.id }))
  assert.equal((await s.hub.remove(row.id)).ok, true)
  assert.doesNotMatch(s.job(), /allow:/)
})

test('two identical yeses are one row, and removing it revokes both', async () => {
  const s = setup()
  const line = { who: WHO, kind: 'prod-read', reach: 'orders', answer: 'yes' as const, once: false, link: '' }
  s.store.addTrustLine(line, 5)
  s.store.addTrustLine(line, 9)
  s.store.addTrustLine({ ...line, who: OTHER }, 9)
  const [mine, theirs] = s.hub.list()
  assert.deepEqual([s.hub.list().length, mine!.who, theirs!.who], [2, WHO, OTHER])
  assert.equal((await s.hub.remove(mine!.id)).ok, true)
  assert.deepEqual(s.store.trustLines().map(l => l.state), ['revoked', 'revoked', 'live'])
})

test('a command allowed again after a hand removal shows the new date', () => {
  const s = setup()
  s.write('posts', 'all')
  s.kag.sync(Date.now())
  s.store.save('grant-times', { 'kagelet:posts:kubectl apply -f web.yaml': 1 })
  s.kag.alwaysAllow(LANE, 'Bash', { command: 'kubectl apply -f web.yaml' })
  assert.ok(s.hub.list().find(p => p.what === 'posts can run kubectl apply -f web.yaml')!.at! > 1)
})

test('a relay listing shows when it was first given, and a new one after a removal is new', () => {
  const s = setup()
  const key = 'CTEST1:1700000000.123456'
  s.store.seen(key, parseSessionKey(key)!.conversation, 'ops', 1)
  const at = () => s.hub.list().find(p => p.id === `relay:${key}`)!.at
  s.commands.relay('allow', key)
  assert.ok(at())
  s.store.save('grant-times', { [`relay:${key}`]: 1 })
  s.commands.relay('allow', key)
  assert.equal(at(), 1)
  s.store.setRelayAllow(key, false)
  s.commands.relay('allow', key)
  assert.ok(at()! > 1)
})
