import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Task } from '../../core/task.ts'
import { openLedgers } from '../ledger.ts'
import { sessionTools } from '../kage-tools.ts'

function session() {
  const dir = mkdtempSync(join(tmpdir(), 'kage-db-together-')), seen = join(dir, 'seen'), turn: Task[] = []
  const command = `f() { echo start >> ${seen}; sleep 0.15; echo end >> ${seen}; case "$1" in *broken*) exit 1;; esac; echo "$1" | grep -o "row_[0-9]"; }; f`
  const t = sessionTools({
    title: 'Kage', owner: () => 'UOWNER001', bot: {} as never, user: {} as never, botDm: () => 'DBOT', dir, ledgers: openLedgers(dir), send: () => true, memory: { own: '/own', owner: '/owner' }, handedOnly: () => false, turn: () => turn,
    dbRoutes: { routes: () => ({ main: command }), maxRows: 10 },
  })
  const task = { type: 'task', content: 'Task from Sam: count the rows', fromOwner: true, meta: { channel: 'C1', thread_ts: '5.5', place: '#ops' }, origin: { channel: 'C1', ts: '5.5' } } as Task
  turn.push(task)
  t.onTask(task)
  const read = (what: string) => t.tools.find(x => x.name === 'db_read')!.run({ channel: 'C1', thread_ts: '5.5', db: 'main', sql: `select ${what}` })
  const mostAtOnce = () => {
    let now = 0, most = 0
    for (const line of readFileSync(seen, 'utf8').trim().split('\n')) { now += line === 'start' ? 1 : -1; most = Math.max(most, now) }
    return most
  }
  return { read, mostAtOnce }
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
