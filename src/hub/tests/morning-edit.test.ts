import { test } from 'node:test'
import assert from 'node:assert/strict'
import { morningEdit } from '../morning-edit.ts'
import type { KageEvent } from '../../core/events.ts'
import type { Schedule } from '../../core/cron.ts'

const now = Date.parse('2026-11-10T05:10:00Z'), HOUR = 3_600_000
const tick = (at: string, outcome: string): KageEvent => ({ at, kind: 'tripwire', who: '', trace: '', chain: '', transcript: '', detail: `tick job=a1 outcome=${outcome} ms=1 kb=0` })

test('the model reads what the job is for and how its later checks went, with private values hidden', async () => {
  const asked: { system: string; prompt: string }[] = []
  const byDay: Record<string, KageEvent[]> = { '2026-11-09': [tick('2026-11-09T23:00:00Z', 'failed')], '2026-11-10': [tick('2026-11-10T01:00:00Z', 'same')] }
  const edit = morningEdit({
    dir: '/tmp', ledgers: { events: d => byDay[d] ?? [] }, zone: () => 'UTC', hide: s => s.replaceAll('hunter2', '[secret]'),
    store: { schedules: () => [{ id: 'a1', prompt: 'Watch the leads, key hunter2' } as Schedule] },
    ask: async a => { asked.push(a); return JSON.stringify({ lines: [{ kind: 'settled', items: [1], text: 'It works again.' }] }) },
  })
  const r = await edit([{ at: now - 7 * HOUR, from: 'job a1', text: 'Monitor failed with hunter2' }], now)
  assert.equal(r?.lines[0]?.kind, 'settled')
  assert.match(asked[0]!.prompt, /Watch the leads/)
  assert.match(asked[0]!.prompt, /2 later checks of this job: 1 worked, 1 failed\. The last one worked\./)
  assert.doesNotMatch(JSON.stringify(asked), /hunter2/)
})

test('with nothing held, no model runs', async () => {
  const edit = morningEdit({ dir: '/tmp', ledgers: { events: () => [] }, store: { schedules: () => [] }, zone: () => 'UTC', hide: s => s, ask: async () => assert.fail('asked') })
  assert.equal(await edit([], now), undefined)
})

test('an item the answer leaves out comes back with its private value hidden', async () => {
  const edit = morningEdit({ dir: '/tmp', ledgers: { events: () => [] }, store: { schedules: () => [] }, zone: () => 'UTC', hide: s => s.replaceAll('hunter2', '[secret]'), ask: async () => '{"lines":[]}' })
  assert.deepEqual((await edit([{ at: now, from: 'job a1', text: 'Deploy failed with key hunter2' }], now))?.lines.map(l => l.text), ['Deploy failed with key [secret]'])
})
