import { test } from 'node:test';
import assert from 'node:assert/strict';
import { noticePlan } from '../notify-plan.ts';

const open = [{ id: 'open', label: 'Open' }];

test('a question Kage waits on rings, offers a button, groups by its chat, and hides its text unless previews are on', () => {
  const event = { kind: 'ask' as const, key: 'C0TEST1:1.1', question: 'Which region should the replica go to?' };
  assert.deepEqual(noticePlan(event, false), { title: 'Kage has a question', body: 'Your answer is needed to continue.', sound: true, buttons: [{ id: 'open', label: 'Answer' }], threadId: 'C0TEST1:1.1', open: 'C0TEST1:1.1' });
  assert.equal(noticePlan(event).title, 'Kage has a question: Which region should the replica go to?');
});

test('a permission Kage waits on asks for a yes and names the request only with previews on', () => {
  const event = { kind: 'card' as const, key: 'C0TEST1:1.1', request: 'Restart the dialer' };
  assert.deepEqual(noticePlan(event, false), { title: 'Kage needs your yes', body: 'Review the request in Kage.', sound: true, buttons: [{ id: 'open', label: 'Review' }], threadId: 'C0TEST1:1.1', open: 'C0TEST1:1.1' });
  assert.equal(noticePlan(event).title, 'Kage needs your yes: restart the dialer');
});

test('a failed turn rings and offers a button, in the main chat and in a private chat', () => {
  assert.deepEqual(noticePlan({ kind: 'failed', key: 'dm', main: true, title: 'Kage' }), { title: 'Kage stopped on a failed step', body: 'Check the failed step in the main chat.', sound: true, buttons: open, threadId: 'dm', open: 'dm' });
  const chat = noticePlan({ kind: 'failed', key: 'mac:m1', main: false, title: 'Deploy staging' }, true);
  assert.equal(chat.title, 'Kage stopped: Deploy staging');
  assert.equal(chat.body, 'Check the failed step in this chat.');
  assert.equal(chat.sound, true);
});

test('a finished task is silent with no buttons, and never says Kage replied', () => {
  const quiet = noticePlan({ kind: 'reply', key: 'mac:m1', main: false, title: 'Draft the update', preview: 'Draft ready' }, false);
  assert.deepEqual(quiet, { title: 'Kage finished a task', body: 'Open the chat to read it.', sound: false, buttons: [], threadId: 'mac:m1', open: 'mac:m1' });
  assert.deepEqual(noticePlan({ kind: 'reply', key: 'mac:m1', main: false, title: 'Draft the update', preview: 'Draft **ready**' }, true), { ...quiet, title: 'Kage finished: Draft the update', body: 'Draft ready' });
  assert.equal(noticePlan({ kind: 'reply', key: 'dm', main: true, title: 'Kage', preview: 'Two calls need review' }).title, 'Kage finished your request');
});

test('an incident rings, while a notice or a result stays silent, and each names what happened', () => {
  const lost = noticePlan({ kind: 'note', key: 'dm', note: { kind: 'incident', at: 1, text: 'Private detail', reason: 'slackDown' } }, false);
  assert.deepEqual(lost, { title: 'Slack disconnected', body: 'Check the connection in Kage.', sound: true, buttons: open, threadId: 'dm', open: 'dm' });
  const held = noticePlan({ kind: 'note', key: 'dm', note: { kind: 'notice', at: 1, text: 'Private detail', reason: 'emailHeld' } }, false);
  assert.deepEqual(held, { title: 'An email was held for your review', body: 'Open Kage to see it.', sound: false, buttons: [], threadId: 'dm', open: 'dm' });
  assert.equal(noticePlan({ kind: 'note', key: 'dm', note: { kind: 'result', at: 1, text: 'Weekly report is ready' } }, true).body, 'Weekly report is ready');
  assert.equal(noticePlan({ kind: 'note', key: 'dm', note: { kind: 'notice', at: 1, text: 'x' } }).title, 'Kage posted a notice');
});

test('a failing runner rings with a button but opens no chat', () => {
  assert.deepEqual(noticePlan({ kind: 'runner' }), { title: 'Kage cannot run Claude Code', body: 'Open Kage for instructions.', sound: true, buttons: open, threadId: 'kage' });
});

test('no plan ever says Kage replied', () => {
  const events = [
    { kind: 'reply' as const, key: 'dm', main: true, title: 'Kage', preview: '' },
    { kind: 'reply' as const, key: 'mac:m1', main: false, title: '', preview: '' },
  ];
  for (const e of events) for (const previews of [false, true]) assert.doesNotMatch(noticePlan(e, previews).title, /replied/);
});

test('a notification shows emoji and keeps the characters inside a name', () => {
  assert.equal(noticePlan({ kind: 'ask', key: 'mac:m1', question: ':beetle: *Is* snake_case_name `a*b` right?' }, true).title, 'Kage has a question: 🪲 Is snake_case_name a*b right?');
});

test('previews mask tokens, keep commands intact and stop before a partial word', () => {
  const key = 'mac:fern';
  const ask = noticePlan({ kind: 'ask', key, question: 'Use\nBearer abcdef1234567890 here?' }, true);
  assert.equal(ask.title, 'Kage has a question: Use Bearer [token] here?');
  const command = noticePlan({ kind: 'card', key, request: '`RUN *Build <input> --dry-run`' }, true);
  assert.equal(command.title, 'Kage needs your yes: RUN *Build <input> --dry-run');
  const start = 'Review ' + 'garden '.repeat(15).trim();
  assert.equal(noticePlan({ kind: 'ask', key, question: start + ' tomorrow?' }, true).title, 'Kage has a question: ' + start);
  const emoji = '👩🏽‍🌾'.repeat(1000);
  const reply = noticePlan({ kind: 'reply', key, main: false, title: emoji, preview: emoji }, true);
  assert.match(reply.body, /^(👩🏽‍🌾)+$/u);
  assert.ok(reply.body.length <= 120);
});

test('card alerts mask inline credentials and keep the rest of the command', () => {
  for (const [command, safe] of [
    ['PGPASSWORD=fernpass psql garden', 'PGPASSWORD=[secret] psql garden'],
    ['TOKEN="fern pass" run job', 'TOKEN=[secret] run job'],
    ['curl -u admin:fernpass https://fern.test', 'curl -u admin:[secret] https://fern.test'],
    ["curl -u 'admin:fern pass' /check", "curl -u 'admin:[secret]' /check"],
    ['mysql -pfernpass garden', 'mysql -p[secret] garden'],
    ['curl -H "x-api-key: fernpass" /check', 'curl -H "x-api-key: [secret]" /check'],
    ["curl -H 'Authorization: Basic fernpass' /check", "curl -H 'Authorization: [secret]' /check"],
    ['curl -H "Authorization: fernpass" /check', 'curl -H "Authorization: [secret]" /check'],
    ["sync --password 'fern pass' garden", 'sync --password [secret] garden'],
    ['sync --password=fernpass garden', 'sync --password=[secret] garden'],
    ['curl -H Authorization:"fern pass" /check', 'curl -H Authorization:[secret] /check'],
    ['git log -pfile --pretty=short', 'git log -pfile --pretty=short'],
  ] as const) {
    const request = '`' + command + '`';
    const plan = noticePlan({ kind: 'card', key: 'mac:fern', request });
    assert.equal(plan.title, 'Kage needs your yes: ' + safe);
  }
});

test('a long unbroken word keeps most of the alert and never splits an emoji', () => {
  const body = (preview: string) => noticePlan({ kind: 'reply', key: 'dm', main: true, title: 'Kage', preview }).body;
  for (const text of ['OK ' + '花'.repeat(150), 'Opened https://fern.test/' + 'a'.repeat(150), '確認 ' + '完了'.repeat(80)]) {
    assert.equal(body(text), text.slice(0, 120));
  }
  assert.equal(body('OK ' + '👩🏽‍🌾'.repeat(40)), 'OK ' + '👩🏽‍🌾'.repeat(16));
  assert.equal(body('a'.repeat(80) + ' ' + 'b'.repeat(50)), 'a'.repeat(80));
});
