import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { settledPage } from '../tools/browser-settle.ts'
import type { Snapshot } from '../../core/browser-act.ts'

const page = (name: string, url = 'https://a.example/'): Snapshot => ({ title: 'A', url, elements: name ? [{ ref: 1, role: 'button', name }] : [] })

function watch(o: { shows: (ms: number) => Snapshot | Error | 'hangs'; before?: Snapshot; loads?: boolean }) {
  let ms = 0, looks = 0, hang = () => undefined as void
  const hung = new Promise<void>(done => { hang = done })
  const settled = settledPage({
    before: o.before, loads: o.loads ?? false,
    clock: { now: () => ms, wait: async n => { ms += n }, timeUp: async n => { await hung; ms = Math.max(ms, n) } },
    look: async () => {
      looks++
      const shown = o.shows(ms)
      if (shown === 'hangs') hang()
      if (shown === 'hangs') return new Promise<Snapshot>(() => undefined)
      if (shown instanceof Error) throw shown
      return shown
    },
  })
  return settled.then(p => ({ p, ms, looks }))
}

describe('waiting for a page after a step', () => {
  test('answers soon after the page stops changing', async () => {
    const r = await watch({ before: page('Send'), shows: ms => page(ms < 600 ? `Sending ${ms}` : 'Sent') })
    assert.equal(r.p?.elements[0]?.name, 'Sent')
    assert.ok(r.ms <= 1_200, String(r.ms))
  })

  test('gives a slow change time before it says nothing changed', async () => {
    const r = await watch({ before: page('Open'), shows: ms => page(ms < 1_000 ? 'Open' : 'Close') })
    assert.equal(r.p?.elements[0]?.name, 'Close')
  })

  test('stops waiting on a page where the step changed nothing', async () => {
    const r = await watch({ before: page('Open'), shows: () => page('Open') })
    assert.equal(r.p?.elements[0]?.name, 'Open')
    assert.ok(r.ms <= 2_000, String(r.ms))
  })

  test('waits through a load: errors, an empty page, then the real one', async () => {
    const r = await watch({ before: page('Old'), loads: true, shows: ms => ms < 500 ? page('Old') : ms < 1_000 ? new Error('the frame was removed') : ms < 2_500 ? page('', 'https://b.example/') : page('New', 'https://b.example/') })
    assert.equal(r.p?.elements[0]?.name, 'New')
  })

  test('gives up on a page that never stops changing, with its latest state', async () => {
    const r = await watch({ before: page('0'), shows: ms => page(String(ms)) })
    assert.ok(r.p)
    assert.ok(r.ms <= 3_000, String(r.ms))
  })

  test('keeps what it last saw when Chrome stops answering', async () => {
    const r = await watch({ before: page('Send'), shows: ms => ms < 400 ? page('Sending') : 'hangs' })
    assert.equal(r.p?.elements[0]?.name, 'Sending')
  })

  test('answers nothing, not an error, when the page can never be read', async () => {
    assert.equal((await watch({ shows: () => new Error('no') })).p, undefined)
  })
})
