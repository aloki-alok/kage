import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { costRows } from '../src/core/ledgers.ts'
import { openLedgers } from '../src/runtime/ledger.ts'
import { openStore } from '../src/runtime/store.ts'
import { emptyInstall, startHub, until } from './local-hub.ts'

test('the hub records each turn as a run with its outcome, and marks a cost it had to estimate', { timeout: 150_000 }, async () => {
  const at = emptyInstall()
  const ledgers = () => openLedgers(join(at.home, '.config', 'kage'))
  const typed = (detail: string) => detail.startsWith('$0.00,')
  const allEnds = () => { const l = ledgers(); try { return l.eventsAfter(0, 1000).filter(e => e.kind === 'run.end' && e.who === 'dm') } finally { l.close() } }
  const ends = () => allEnds().filter(e => !typed(e.detail))
  let hub: Awaited<ReturnType<typeof startHub>> | undefined
  const due = (say: string, total: number) => openStore(join(at.home, '.config', 'kage', 'kage.db')).addSchedule({ id: say, key: 'dm', cron: '* * * * *', prompt: `say ${say} BILL-${total}`, recurring: false, fromOwner: true, created: Date.now() - 120_000, lastFired: 0 })
  try {
    for (const [say, total] of [['first', 30], ['second', 2]] as const) {
      await hub?.stop()
      hub = await startHub(at)
      await hub.tell(`say ready ${say}`, `echo: say ready ${say}`)
      const done = ends().length
      due(say, total)
      await hub.said(`echo: say ${say}`, 40_000)
      await until(`run end for ${say}`, 20_000, async () => ends().length > done, () => JSON.stringify(ledgers().eventsAfter(0, 1000).map(e => [e.kind, e.who, e.detail])) + hub!.log().slice(-1500))
    }
    assert.equal(allEnds().filter(e => typed(e.detail) && / outcome=ok /.test(e.detail)).length, 2, 'each typed message is a run too')
    const [first, second] = ends()
    assert.match(first!.detail, /^\$30\.00, reported|^\$30\.00, no report/)
    assert.match(first!.detail, / outcome=ok start=warm$/)
    assert.match(second!.detail, / outcome=ok start=warm cost=estimated$/)
    const l = ledgers()
    assert.deepEqual(costRows(l.text('costs')).map(r => [r.usd, r.total, r.estimated]), [[30, 30, false], [2, 2, true]])
    l.close()
  } finally {
    await hub?.stop()
    rmSync(at.home, { recursive: true, force: true })
  }
})

test('a job run while its thread is mid-turn joins the open run instead of cutting it', { timeout: 150_000 }, async () => {
  const at = emptyInstall()
  const db = () => join(at.home, '.config', 'kage', 'kage.db')
  const runs = () => { const l = openLedgers(join(at.home, '.config', 'kage')); try { return l.eventsAfter(0, 1000).filter(e => e.who === 'dm' && e.kind.startsWith('run.')) } finally { l.close() } }
  let hub: Awaited<ReturnType<typeof startHub>> | undefined
  try {
    hub = await startHub(at)
    await hub.tell('say ready', 'echo: say ready')
    for (const [id, prompt] of [['held', 'PLEASE-HOLD say held'], ['joins', 'say joins']] as const) {
      openStore(db()).addSchedule({ id, key: 'dm', cron: '0 0 1 1 *', prompt, recurring: true, fromOwner: true, created: Date.now(), lastFired: Date.now() })
      const asked = await hub.act('job', { id, action: 'run' })
      assert.ok(!asked.refused, JSON.stringify(asked))
    }
    await hub.said('echo: say joins', 40_000)
    assert.deepEqual(runs().map(e => [e.kind, / outcome=(\S+)|^(scheduled \S+|task from the owner)|^(cut)/.exec(e.detail)?.slice(1).find(Boolean)]), [['run.start', 'task from the owner'], ['run.end', 'ok'], ['run.start', 'scheduled held'], ['run.end', 'ok']])
  } finally {
    await hub?.stop()
    rmSync(at.home, { recursive: true, force: true })
  }
})
