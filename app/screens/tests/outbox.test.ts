import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOutbox } from '../outbox.ts';
import type { UploadRead } from '../../hub-client/upload.ts';

const photo = () => new File(['pixels'], 'photo.jpg', { type: 'image/jpeg' });
const context = { asked: 2, session: 's1' };

function setup({ acted = { ok: true } as { ok: true; key?: string; held?: true } | { ok: false; why: string } } = {}) {
  const uploads: ((read: UploadRead) => void)[] = [], sent: { action: string; fields: Record<string, unknown> }[] = [], saved = new Map<string, string>();
  const box = createOutbox({
    most: 1_000_000,
    upload: () => new Promise(done => uploads.push(done)),
    act: async (action, fields) => { sent.push({ action, fields }); return acted; },
    load: key => saved.get(key),
    save: (key, text) => { if (text) saved.set(key, text); else saved.delete(key); },
  });
  return { box, uploads, sent, saved };
}

test('a message with a photo is still sent when its chat is left during the upload', async () => {
  const { box, uploads, sent, saved } = setup();
  box.write('a', 'Look at this');
  box.addFiles('a', [photo()]);
  const sending = box.send('a', context);
  assert.equal(box.of('a').held.sending, true);
  box.write('b', 'Something else');
  assert.equal(box.of('b').held.sending, false);
  uploads[0]?.({ ref: 'r1' });
  await sending;
  assert.deepEqual(sent, [{ action: 'tell', fields: { key: 'a', text: 'Look at this', refs: ['r1'] } }]);
  assert.equal(box.of('a').draft, '');
  assert.equal(box.of('a').held.files.length, 0);
  assert.equal(box.of('a').pending?.text, 'Look at this');
  assert.equal(box.of('b').draft, 'Something else');
  assert.deepEqual([...saved], [['b', 'Something else']]);
});

test('a photo that fails keeps the words and the photo, and the next try does not upload a saved one again', async () => {
  const { box, uploads, sent } = setup();
  box.write('a', 'Two photos');
  box.addFiles('a', [photo(), photo()]);
  const first = box.send('a', context);
  uploads[0]?.({ ref: 'r1' });
  await new Promise(setImmediate);
  uploads[1]?.({ why: 'No connection.' });
  await first;
  assert.equal(sent.length, 0);
  assert.equal(box.of('a').draft, 'Two photos');
  assert.equal(box.of('a').problem, 'Could not attach photo.jpg. No connection.');
  assert.equal(box.of('a').held.sending, false);
  const second = box.send('a', context);
  uploads[2]?.({ ref: 'r2' });
  await second;
  assert.equal(uploads.length, 3);
  assert.deepEqual(sent[0]?.fields.refs, ['r1', 'r2']);
});

test('pressing send twice sends once, and an empty message is not sent', async () => {
  const { box, sent } = setup();
  await box.send('a', context);
  box.write('a', 'Once');
  await Promise.all([box.send('a', context), box.send('a', context)]);
  assert.equal(sent.length, 1);
});

test('a refused message keeps its words and says why', async () => {
  const { box } = setup({ acted: { ok: false, why: 'Kage is off.' } });
  box.write('a', 'Hello');
  await box.send('a', context);
  assert.equal(box.of('a').draft, 'Hello');
  assert.equal(box.of('a').problem, 'Kage is off.');
  assert.equal(box.of('a').pending, undefined);
});

test('a message that starts another chat names that chat, and leaves nothing waiting in the old one', async () => {
  const { box } = setup({ acted: { ok: true, key: 'mac:new' } });
  box.write('a', 'Start this');
  assert.deepEqual(await box.send('a', context), { key: 'mac:new' });
  assert.equal(box.of('a').pending, undefined);
});

test('a saved draft comes back, words typed while sending are kept, and a watcher hears each change', async () => {
  const { box, uploads, saved } = setup();
  saved.set('a', 'From before');
  assert.equal(box.of('a').draft, 'From before');
  assert.equal(box.of('a'), box.of('a'));
  let heard = 0;
  const leave = box.watch(() => { heard += 1; });
  box.addFiles('a', [photo()]);
  const sending = box.send('a', context);
  box.write('a', 'From before, and more');
  uploads[0]?.({ ref: 'r1' });
  await sending;
  assert.equal(box.of('a').draft, 'From before, and more');
  assert.ok(heard > 3);
  const before = heard;
  leave();
  box.write('a', 'x');
  assert.equal(heard, before);
});

test('files not sent yet are known in any chat, until they are sent or removed', async () => {
  const { box } = setup();
  assert.equal(box.holdsFiles(), false);
  box.addFiles('a', [photo()]);
  box.write('b', 'words only');
  assert.equal(box.holdsFiles(), true);
  box.removeFile('a', 0);
  assert.equal(box.holdsFiles(), false);
});
