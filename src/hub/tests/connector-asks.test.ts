import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { openWaiting } from '../../core/ledgers.ts'
import { openLedgers } from '../../runtime/ledger.ts'
import { connectorAsks } from '../connector-asks.ts'

function setup() {
  const ledgers = openLedgers(mkdtempSync(`${tmpdir()}/asks-`)), kept = new Map<string, unknown>(), said: string[] = [], slack = { up: true }
  const asks = connectorAsks({ ledgers, saved: { load: k => kept.get(k), save: (k, v) => void kept.set(k, v) }, say: async t => { if (slack.up) said.push(t); return slack.up } })
  return { ledgers, asks, said, slack, waiting: () => openWaiting(ledgers.text('waiting')).map(i => i.what) }
}

test('a connector that needs the owner is asked for once and waits on their list', async () => {
  const s = setup()
  await s.asks.need(['mail'], 'Sign in to mail.')
  await s.asks.need(['mail'], 'Sign in to mail.')
  assert.deepEqual([s.said, s.waiting()], [['Sign in to mail.'], ['Sign in to mail.']])
})

test('when the connector is back, the ask closes itself with no message', async () => {
  const s = setup()
  await s.asks.need(['mail', 'stats'], 'Sign in to mail and stats.')
  s.asks.back(['mail'])
  assert.equal(s.waiting().length, 1)
  s.asks.back(['stats'])
  assert.deepEqual([s.waiting(), s.said.length], [[], 1])
})

test('a connector that breaks again after it was back is asked for again', async () => {
  const s = setup()
  await s.asks.need(['mail'], 'Sign in to mail.')
  s.asks.back(['mail'])
  await s.asks.need(['mail'], 'Sign in to mail.')
  assert.deepEqual([s.said.length, s.waiting().length], [2, 1])
})

test('an ask that did not reach the owner is not marked as asked', async () => {
  const s = setup()
  s.slack.up = false
  assert.equal(await s.asks.need(['mail'], 'Sign in to mail.'), false)
  s.slack.up = true
  await s.asks.need(['mail'], 'Sign in to mail.')
  assert.deepEqual([s.said.length, s.waiting().length], [1, 1])
})

test('an unrelated message in the owner\'s DM does not close the ask', async () => {
  const s = setup()
  await s.asks.need(['mail'], 'Sign in to mail.')
  s.ledgers.add('waiting', ['answered', 'D1:', '', ''])
  assert.deepEqual(s.waiting(), ['Sign in to mail.'])
})

test('an ask that left the list while the connector is still gone is asked again', async () => {
  const s = setup()
  await s.asks.need(['mail'], 'Sign in to mail.')
  for (const i of openWaiting(s.ledgers.text('waiting'))) s.ledgers.add('waiting', ['expired', i.thread, '', i.what])
  await s.asks.need(['mail'], 'Sign in to mail.')
  assert.deepEqual([s.said.length, s.waiting().length], [2, 1])
})
