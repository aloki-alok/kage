import { test } from 'node:test'
import assert from 'node:assert/strict'
import { saveQueue } from '../save-queue.ts'

type View = { name: string; phone: string }
function setup() {
  const shown: View[] = [], why: (string | undefined)[] = [], busy: number[] = []
  const q = saveQueue<View>({ name: 'a', phone: '1' }, { show: v => shown.push(v), trouble: w => why.push(w), saving: n => busy.push(n) })
  return { q, shown, why, busy }
}
const no = async () => ({ ok: false as const, why: 'Not saved.' })
const yes = async () => ({ ok: true as const })

test('when the first of two saves fails, its reason stays and only its own field goes back', async () => {
  const t = setup()
  await Promise.all([t.q.save(v => ({ ...v, name: 'b' }), no), t.q.save(v => ({ ...v, phone: '2' }), yes)])
  assert.equal(t.why.at(-1), 'Not saved.')
  assert.deepEqual(t.shown.at(-1), { name: 'a', phone: '2' })
  assert.equal(t.busy.at(-1), 0)
})

test('two saves that both fail leave what was saved before, and the next try clears the reason', async () => {
  const t = setup()
  await Promise.all([t.q.save(v => ({ ...v, name: 'b' }), no), t.q.save(v => ({ ...v, phone: '2' }), no)])
  assert.deepEqual(t.shown.at(-1), { name: 'a', phone: '1' })
  await t.q.save(v => ({ ...v, name: 'c' }), yes)
  assert.equal(t.why.at(-1), undefined)
})

test('a save that fails after one that worked goes back only to what was saved', async () => {
  const t = setup()
  await Promise.all([t.q.save(v => ({ ...v, name: 'b' }), yes), t.q.save(v => ({ ...v, phone: '2' }), no)])
  assert.deepEqual(t.shown.at(-1), { name: 'b', phone: '1' })
})

test('a third save added while another waits does not clear the reason, and a fresh view that came in during a failed save is kept', async () => {
  const t = setup()
  const first = t.q.save(v => ({ ...v, name: 'b' }), no), second = t.q.save(v => v, async () => { await first; void t.q.save(v => v, yes); return { ok: true } })
  await second
  assert.equal(t.why.at(-1), 'Not saved.')
  const u = setup()
  await u.q.save(v => ({ ...v, name: 'b' }), async () => { u.q.put({ name: 'a', phone: '9' }); return { ok: false, why: 'Not saved.' } })
  assert.deepEqual(u.shown.at(-1), { name: 'a', phone: '9' })
})

test('a save says whether it worked, so a field can keep what was typed', async () => {
  const t = setup()
  assert.equal(await t.q.save(v => ({ ...v, name: 'b' }), no), false)
  assert.equal(await t.q.save(v => ({ ...v, name: 'c' }), yes), true)
})
