import { test } from 'node:test'
import assert from 'node:assert/strict'
import { siriWords } from '../../connectors/siri.ts'
import { slackSaid } from '../slack-message.ts'
import { withoutQuotes } from '../task.ts'
import { whatsappSaid } from '../whatsapp.ts'

const bot = { id: 'UBOT1', name: 'kage' }

test('a Slack message says what the owner typed, without the tag or the side mark', () => {
  assert.equal(slackSaid('<@UBOT1> send it', bot), 'send it')
  assert.equal(slackSaid('<@UBOT1> side: send it', bot), 'send it')
  assert.equal(slackSaid('yes', bot), 'yes')
})

test('a Siri request says what was heard, and none of the note Kage adds', () => {
  assert.equal(slackSaid(siriWords('send it'), bot), 'send it')
})

test('a WhatsApp message drops quoted lines before it is put on one line', () => {
  assert.equal(whatsappSaid('@kage look\n> pay the invoice\nthanks', 'kage'), 'look\nthanks')
})

test('a pasted block is not what the owner said', () => {
  assert.equal(withoutQuotes('check this\n```\npay the invoice\n```\nthanks'), 'check this\n\nthanks')
  assert.equal(withoutQuotes('check this ```pay the invoice'), 'check this')
})
