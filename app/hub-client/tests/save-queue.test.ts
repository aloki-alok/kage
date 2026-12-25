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
