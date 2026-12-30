import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Task } from '../../core/task.ts'
import { openLedgers } from '../ledger.ts'
import { sessionTools } from '../kage-tools.ts'

function session(kagelet?: string) {
  const dir = mkdtempSync(join(tmpdir(), 'kage-db-together-')), seen = join(dir, 'seen'), turn: Task[] = []
  const command = `f() { echo start >> ${seen}; sleep 0.15; echo end >> ${seen}; case "$1" in *broken*) exit 1;; esac; echo "$1" | grep -o "row_[0-9]"; }; f`
  const t = sessionTools({
    title: 'Kage', owner: () => 'UOWNER001', bot: {} as never, user: {} as never, botDm: () => 'DBOT', dir, ledgers: openLedgers(dir), send: () => true, memory: { own: '/own', owner: '/owner' }, handedOnly: () => false, turn: () => turn,
    ...kagelet && { kagelet, dbRead: { command: () => command, maxRows: 10, timeoutMs: 5_000 } },
    dbRoutes: { routes: () => ({ main: command }), maxRows: 10 },
  })
  const task = { type: 'task', content: 'Task from Sam: count the rows', fromOwner: true, meta: { channel: 'C1', thread_ts: '5.5', place: '#ops' }, origin: { channel: 'C1', ts: '5.5' } } as Task
  turn.push(task)
  t.onTask(task)
  const read = (what: string, signal?: AbortSignal) => t.tools.find(x => x.name === 'db_read')!.run({ channel: 'C1', thread_ts: '5.5', db: 'main', sql: `select ${what}` }, signal)
  const mostAtOnce = () => {
    let now = 0, most = 0
    for (const line of readFileSync(seen, 'utf8').trim().split('\n')) { now += line === 'start' ? 1 : -1; most = Math.max(most, now) }
    return most
  }
  const started = () => readFileSync(seen, 'utf8').split('\n').filter(line => line === 'start').length
  return { read, mostAtOnce, started }
}

test('several database reads in one step run side by side, three at most, and each gets its own rows', async () => {
  const s = session()
  const answers = await Promise.all([1, 2, 3, 4, 5, 6].map(n => s.read(`row_${n}`)))
  assert.deepEqual(answers.map(a => a.text.trim()), [1, 2, 3, 4, 5, 6].map(n => `row_${n}`))
  assert.equal(s.mostAtOnce(), 3)
})

test('a read that fails gives its place to the next one', async () => {
  const s = session()
  const answers = await Promise.all(['broken', 'broken', 'broken', 'row_4'].map(what => s.read(what)))
  assert.deepEqual(answers.map(a => a.isError), [true, true, true, undefined])
})

test('a read still waiting when the owner stops the step never reaches the database', async () => {
  const s = session(), stop = new AbortController()
  const reads = [1, 2, 3, 4, 5].map(n => s.read(`row_${n}`, stop.signal))
  await new Promise(r => setTimeout(r, 50))
  stop.abort()
  const answers = await Promise.all(reads)
  assert.deepEqual(answers.slice(3).map(a => a.text), Array(2).fill('refused: the step was stopped before this read began'))
  assert.equal(s.started(), 3)
})

test('a kagelet has the same limit, and one session never waits for another', async () => {
  const job = session('calls'), other = session()
  await Promise.all([...[1, 2, 3, 4].map(n => job.read(`row_${n}`)), ...[1, 2, 3].map(n => other.read(`row_${n}`))])
  assert.deepEqual([job.mostAtOnce(), other.mostAtOnce()], [3, 3])
})
