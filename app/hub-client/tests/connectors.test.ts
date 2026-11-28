import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readConnectors } from '../connectors.ts'

test('each connector shows one state from its setup and its health, with the command that turns it on when it is not on', () => {
  const setup = { rows: [
    { name: 'github', state: 'on', step: '' },
    { name: 'sms', state: 'off', step: 'run kage connector on sms to turn it back on' },
    { name: 'email', state: 'unset', missing: ['connectors.email.address'], step: 'needs connectors.email.address: run kage connector on email in a terminal to be asked' },
    { name: 'meeting', state: 'on', step: '' },
    { name: 'whatsapp', state: 'on', step: '' },
    { name: 'browser', state: 'on', step: '' },
  ] }
  const health = { rows: [
    { name: 'github', on: true, bridgeDown: false, lastHeardAt: '2026-11-29T09:58:00Z', failedLastHour: 0, lastFailure: null },
    { name: 'meetings', on: true, bridgeDown: false, lastHeardAt: null, failedLastHour: 2, lastFailure: 'token expired' },
    { name: 'whatsapp', on: true, bridgeDown: true, lastHeardAt: null, failedLastHour: 0, lastFailure: null },
    { name: 'slack', on: true, transport: 'socket', bridgeDown: false, lastHeardAt: null, failedLastHour: 0, lastFailure: null },
    { name: 'jev', on: true, callsToday: 0, failedToday: 0 },
    { name: 7 },
  ] }
  assert.deepEqual(readConnectors(setup, health), [
    { name: 'meeting', title: 'Meetings', state: 'trouble', failed: 2, problem: 'token expired' },
    { name: 'whatsapp', title: 'WhatsApp', state: 'trouble', failed: 0, problem: 'Its bridge is not answering' },
    { name: 'sms', title: 'SMS', state: 'off', failed: 0, command: 'kage connector on sms' },
    { name: 'email', title: 'Email', state: 'unset', failed: 0, command: 'kage connector on email' },
    { name: 'browser', title: 'Browser', state: 'on', failed: 0 },
    { name: 'github', title: 'GitHub', state: 'on', failed: 0, heard: Date.parse('2026-11-29T09:58:00Z') },
    { name: 'jev', title: 'Jev', state: 'on', failed: 0 },
    { name: 'slack', title: 'Slack', state: 'on', failed: 0 },
  ])
})

test('a connectors answer that is not a list reads as no connectors, so the page shows its empty state', () => {
  assert.deepEqual(readConnectors(null, { rows: 'x' }), [])
})
