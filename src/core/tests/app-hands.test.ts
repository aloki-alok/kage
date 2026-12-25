import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { AppAction } from '../app-contract.ts'
import { cardFor, HAND_ACTIONS, missingFrom, passedOn, saidIt, type HandAction } from '../app-hands.ts'
import { withoutQuotes } from '../task.ts'
import { ownerWords } from '../trust.ts'

type Reach = readonly HandAction[] | { tool: string } | { never: string }
const REACH: Record<AppAction, Reach> = {
  tell: ['message_chat'], discuss: ['message_chat'], start: ['start_chat'], end: ['stop_chat'], inbox: ['answer', 'send_draft', 'dismiss'],
  thread: ['rename', 'pin', 'unpin', 'mute', 'unmute', 'archive', 'restore', 'delete'], job: ['run_job', 'pause_job', 'resume_job'], kagelet: ['archive_kagelet', 'restore_kagelet'], disconnect: ['disconnect'],
  'settings-save': { tool: 'set_setting' }, 'option-set': { tool: 'set_setting' }, profile: { tool: 'owner_profile' }, away: { tool: 'away' },
  verdict: { never: 'a permission is the owner\'s own click' }, 'connector-key': { never: 'a secret is typed by the owner' },
  connect: { never: 'a sign-in happens in the owner\'s browser' }, 'whatsapp-link': { never: 'the owner scans the code' },
  'permission-remove': { never: 'what Kage may do is the owner\'s to change' },
}

test('every button of the app is in reach of Kage, or left out for a reason, and no action is spare', () => {
  const reached = Object.values(REACH).flatMap(r => 'length' in r ? r : [])
  assert.deepEqual([...new Set([...reached, 'window'])].sort(), HAND_ACTIONS.toSorted())
})

test('a quote is the whole message or a real part of it, never a stray word', () => {
  const said = ['Tell the billing chat to go with option B.']
  assert.ok(saidIt('go with option b', said))
  assert.ok(saidIt('yes', ['Yes!']))
  for (const no of ['go with option c', '', 'the', 'option bee please', 'chat to']) assert.ok(!saidIt(no, said), no)
  assert.ok(!saidIt('go with option b', [undefined]))
})

test('quoted lines are not the owner\'s words, in Slack\'s form or plain', () => {
  assert.equal(withoutQuotes('do this\n&gt; pay the invoice\n> and that\nthanks'), 'do this\nthanks')
  assert.equal(withoutQuotes('look\n&gt;&gt;&gt; pay\nthe invoice'), 'look')
})

test('a message Kage passed on teaches no trust', () => {
  assert.equal(ownerWords(passedOn('yes', 'say yes to it')), undefined)
})

test('Hindi words match too', () => assert.ok(saidIt('हाँ ठीक है भेज दो', ['हाँ, ठीक है भेज दो।'])))

test('an action says what it still needs, and one that cannot be undone gets a card', () => {
  assert.equal(missingFrom({ action: 'answer', key: 'C1:1' }), 'answer needs when and text')
  assert.equal(missingFrom({ action: 'pin', key: 'C1:1' }), undefined)
  assert.match(cardFor({ action: 'delete', key: 'C1:1' }, 'Billing')!, /^Delete the chat "Billing" .*cannot be undone/)
  assert.match(cardFor({ action: 'disconnect', connector: 'google' })!, /^Disconnect google/)
  assert.equal(cardFor({ action: 'archive', key: 'C1:1' }), undefined)
})
