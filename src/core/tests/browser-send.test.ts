import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isSecret, onlyOpensABox, sendAct } from '../browser-send.ts'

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

test('a link or a plain row sends only when its whole name is the send word', () => {
  for (const role of ['link', 'element']) {
    for (const n of ['Send', 'Send now', 'Post', 'Reply', 'Publish', 'Send (⌘Enter)']) assert.equal(sendAct(click, el(n, role)), true, `${role} ${n}`)
    for (const n of ['Post mortem: outage on 12 May', 'Send us feedback', 'Comment policy', 'Post a job', 'Publish your first package | npm Docs']) assert.equal(sendAct(click, el(n, role)), false, `${role} ${n}`)
  }
  assert.equal(sendAct(click, el('Schedule send', 'menuitem')), true)
})

test('asking for a code or a sign-in link is not a send, and sending code to someone is', () => {
  for (const n of ['Send OTP', 'Send code', 'Send verification code', 'Send magic link', 'Send login link', 'Send OTP via SMS'])
    assert.equal(sendAct(click, el(n)), false, n)
  for (const n of ['Send code review', 'Send link', 'Send code to Sam']) assert.equal(sendAct(click, el(n)), true, n)
})

test('Enter in a sign-in or plain form field is not a send, and a message box stays one', () => {
  const typed = [{ field: 'box', text: 'x' }]
  for (const n of ['Email', 'Enter your email', 'Enter your password', 'Confirm password', 'Phone number', 'Mobile number', 'Full name', 'Code', 'OTP', 'Enter OTP', 'Subject', 'Title', 'City', 'Where to?', 'Quick open', 'Type to search', 'Rename', 'New folder name'])
    assert.equal(sendAct(enter, el(n, 'textbox'), typed), false, n)
  for (const n of ['Message #password-resets', 'Reply to Title', 'Message Subject Matter Experts', 'Add a code review comment', 'Write an email', 'Email Sam a message'])
    assert.equal(sendAct(enter, el(n, 'textbox'), typed), true, n)
  assert.equal(sendAct(click, el('Submit'), [{ field: 'Email', text: 'a@b.example' }]), false)
})

test('texting a message is a send, asking for a code by text is not', () => {
  for (const n of ['Send SMS', 'Send an SMS']) assert.equal(sendAct(click, el(n)), true, n)
  assert.equal(sendAct(click, el('Send code via SMS')), false)
})

test('a long message in a box with no label is not read as the name of the box', () => {
  for (const start of ['To all of you, ', 'Your password policy, ', 'Search teams, ']) {
    const body = start + 'x'.repeat(600)
    const box = { ...el(body, 'textbox', body.slice(0, 500)), ref: 2 }
    assert.equal(onlyOpensABox(el('Reply'), [], [box]), false, start)
    assert.equal(sendAct(enter, box), true, start)
    assert.equal(isSecret(box), false, start)
  }
  assert.equal(isSecret(el('Password', 'textbox', 'P')), true)
})

test('a password or recovery phrase is secret in the common languages too', () => {
  for (const n of ['Recovery phrase', 'Seed phrase', 'Contraseña', 'Mot de passe', 'Passwort', 'Senha', 'पासवर्ड', 'パスワード', '密码'])
    assert.equal(isSecret(el(n, 'textbox', 'x')), true, n)
  for (const n of ['Phrase of the day', 'Nombre', 'Message']) assert.equal(isSecret(el(n, 'textbox', 'x')), false, n)
})

test('Enter that presses a send button is a send, and so is a button with no name after a message was typed', () => {
  const field = (submits?: string) => ({ ...el('Email', 'textbox', 'asha@example.com'), ...submits !== undefined && { submits } })
  const message = { field: 'Write a message', text: 'I quit' }, subject = { field: 'Subject', text: 'Today' }
  assert.equal(sendAct(enter, field('Send invite')), true)
  assert.equal(sendAct(enter, field('Save')), false)
  assert.equal(sendAct(enter, field(''), [message, subject]), true)
  assert.equal(sendAct(enter, field(''), [subject]), false)
  assert.equal(sendAct(click, el(''), [message, subject]), true)
  assert.equal(sendAct(click, el(''), [subject]), false)
})
