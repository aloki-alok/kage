import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sendAct } from '../browser-send.ts'

const click = { action: 'click', ref: 1 } as const
const enter = { action: 'press', key: 'Enter' } as const
const el = (name: string, role = 'button', value?: string) => ({ ref: 1, role, name, ...value !== undefined && { value } })

test('a click on a control that sends or publishes is a send', () => {
  for (const n of ['Send', 'Send (⌘Enter)', 'Send now', 'Send message', 'Send\u200b', 'Schedule send', 'Post', 'Post reply', 'Post all', 'Reply', 'Publish', 'Publish release', 'Comment', 'Add a comment', 'Add single comment', 'Tweet', 'Retweet', 'Repost', 'Submit reply', 'Submit review', 'Submit new issue', 'Create pull request', 'Close with comment', 'Share now', 'Envoyer (labelled "Send")'])
    assert.equal(sendAct(click, el(n)), true, JSON.stringify(n))
})

test('everyday look-alikes are not a send', () => {
  for (const n of ['Reply all', 'Posts', 'Sent', 'Comments', '12 comments', 'Replies', 'Post-mortem notes', 'Search', 'Submit', 'Sender', 'Publications', 'Share', 'Save draft', 'Discard', 'Next', 'Asha Rao Are you free today?', ''])
    assert.equal(sendAct(click, el(n)), false, JSON.stringify(n))
})

test('Submit and an unnamed button send only after typing a message', () => {
  const typed = [{ field: 'Write a reply', text: 'on it' }]
  for (const n of ['Submit', '']) assert.ok(sendAct(click, el(n), typed), JSON.stringify(n))
  for (const n of ['Submit', '']) assert.equal(sendAct(click, el(n), [{ field: 'Search', text: 'x' }]), false, JSON.stringify(n))
})

test('Enter sends from a message box that holds something', () => {
  const typed = [{ field: 'box', text: 'hi' }]
  for (const n of ['Message #general', 'Type a message', 'Add a comment', 'Aa', 'Post text', ''])
    assert.ok(sendAct(enter, el(n, 'textbox'), typed), JSON.stringify(n))
  assert.ok(sendAct(enter, el('Message #general', 'textbox', 'a draft already there')))
  assert.ok(sendAct(enter, el('find me at 5 (labelled "Message Sam")', 'textbox', 'find me at 5'), typed))
  assert.ok(sendAct(enter, el('search the logs please', 'textbox', 'search the logs please'), typed))
  assert.ok(sendAct(enter, el('Write a reply', 'combobox'), typed))
  assert.ok(sendAct(enter, el('Send'), []))
})

test('Enter elsewhere is not a send', () => {
  const typed = [{ field: 'box', text: 'kage' }]
  assert.equal(sendAct(enter, el('Message #general', 'textbox')), false)
  for (const e of [el('Search', 'searchbox'), el('Search mail', 'textbox'), el('Search', 'combobox'), el('To recipients', 'combobox'), el('Filter by name', 'textbox'), el('Address and search bar', 'textbox'), el('Next', 'button'), el('Inbox', 'link')])
    assert.equal(sendAct(enter, e, typed), false, e.name)
  assert.equal(sendAct({ action: 'press', key: 'Tab' }, el('Message #general', 'textbox'), typed), false)
  assert.equal(sendAct({ action: 'type', ref: 1, text: 'hi' }, el('Message #general', 'textbox'), typed), false)
})
