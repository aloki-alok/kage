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

const LINK = 'https://test.slack.com/archives/CTEST1/p1700000000123456'
const LANE = 'CTEST1:1700000000.123456#side-kagelet-posts'
const WHO = 'UTEST0001'

function setup(config: { shared?: string[]; teammateDb?: string[]; claude?: string[] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'kage-perm-'))
  writeJob(kageletsDir(dir), 'posts', `---\nthread: ${LINK}\nschedule: 0 9 * * *\ntools: WebSearch\nby: owner\n---\nDeploy staging.\n`)
  const ledgers = openLedgers(dir), store = openStore(':memory:')
  const kag = hubKagelets({ dir, kl: {}, mem: { own: join(dir, 'm1'), owner: join(dir, 'm2') }, store, ledgers,
    runs: runEvents(ledgers, () => 't1'), title: 'Kage', notify: () => {}, hasSdk: () => true, runNow: () => undefined, toSession: () => 'sent', lanes: { busy: () => false, last: () => 0, cut: () => {} },
    idle: () => true, paused: () => undefined, tripwires: () => ({}) })
  kag.sync(Date.now())
  const dropped: string[] = []
  const commands = ownerCommands({ store, dropRelay: (k: string) => dropped.push(k) } as unknown as Parameters<typeof ownerCommands>[0])
  const hub = permissionHub({ store, kagelets: kag, relay: commands.relay, placeOf: () => '#ops', config: () => ({ shared: [], teammateDb: [], claude: [], ...config }) })
  return { dir, store, ledgers, kag, hub, dropped, job: () => readFileSync(join(kageletsDir(dir), 'posts', 'job.md'), 'utf8') }
}

test('a standing yes to a step stops clearing it as soon as it is removed', async () => {
  const s = setup()
  const id = s.store.addTrustLine({ who: WHO, kind: 'step', reach: 'script.sh@0123456789ab', answer: 'yes', once: false, link: 'kage trust add' }, 5)
  s.store.addTrustLine({ who: WHO, kind: 'step', reach: 'other@0123456789ab', answer: 'yes', once: true, link: '' }, 5)
  s.store.addTrustLine({ who: WHO, kind: 'prod-read', reach: 'orders', answer: 'no', once: false, link: '' }, 5)
  assert.deepEqual(s.hub.list().map(p => p.id), [`trust:${id}`])
  const gate = async (run: string) => {
    const g = hubSteps({ mode: () => 'on', lines: () => s.store.trustLines(), home: s.dir, ledgers: s.ledgers })
    g.started(`K:${run}`, run, 'make report', WHO)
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
  const [row] = s.hub.list()
  assert.equal(row!.id, `kagelet:posts:${command}`)
  assert.ok(row!.at)
  assert.equal((await s.hub.remove(row!.id)).ok, true)
  assert.ok(refused())
  assert.doesNotMatch(s.job(), /allow:/)
  assert.deepEqual(s.hub.list(), [])
})

test('a removed standing approval takes the tool from every kagelet that held it by it', async () => {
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
  const s = setup({ shared: ['mcp__x__read'], teammateDb: ['orders'], claude: ['Bash(npm test)'] })
  const rows = s.hub.list()
  assert.deepEqual(rows.map(p => [p.what, p.source, p.config]), [
    ['Teammates’ tasks can use mcp__x__read', 'Set in config.json, sharedTools', true],
    ['Teammates’ tasks can read the orders database', 'Set in config.json, dbRead.teammateRoutes', true],
    ['Claude Code runs Bash(npm test) without asking', 'Set in your Claude Code settings.json, permissions.allow', true],
  ])
  for (const row of rows) assert.equal((await s.hub.remove(row.id)).ok, false)
})
