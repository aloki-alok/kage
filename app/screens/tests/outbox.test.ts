import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOutbox, placeIn, stillPending, stillWaiting, type Ask } from '../outbox.ts';
import type { UploadRead } from '../../hub-client/upload.ts';

const photo = () => new File(['pixels'], 'photo.jpg', { type: 'image/jpeg' });
const context = { asked: 2, session: 's1' };

type Reply = { ok: true; key?: string; held?: true } | { ok: false; why: string; unreached?: true };
function setup({ acted = { ok: true } as Reply, replies = [] as Reply[], saved = new Map<string, string>() } = {}) {
  const uploads: ((read: UploadRead) => void)[] = [], sent: { action: string; fields: Record<string, unknown> }[] = [], ids: unknown[] = [];
  const box = createOutbox({
    most: 1_000_000,
    upload: () => new Promise(done => uploads.push(done)),
    act: async (action, { sendId, ...fields }) => { ids.push(sendId); sent.push({ action, fields }); return replies.shift() ?? acted; },
    load: key => saved.get(key),
    save: (key, text) => { if (text) saved.set(key, text); else saved.delete(key); },
  });
  return { box, uploads, sent, saved, ids };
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

test('a message shows as your own while it is still sending, and stays saved until the hub takes it', async () => {
  const { box, saved } = setup()
  box.write('a', 'Hello')
  const sending = box.send('a', context)
  assert.deepEqual(box.of('a').pending, { text: 'Hello', session: 's1', askedAt: 2, sending: true })
  assert.equal(box.of('a').draft, '')
  assert.equal(saved.get('a'), 'Hello')
  await sending
  assert.deepEqual(box.of('a').pending, { text: 'Hello', session: 's1', askedAt: 2 })
  assert.equal(saved.get('a'), undefined)
})

test('a message the hub does not take goes back to the box, before anything typed since', async () => {
  const { box, saved } = setup({ acted: { ok: false, why: 'Not running.' } })
  box.write('a', 'Hello')
  const sending = box.send('a', context)
  box.write('a', 'and more')
  await sending
  assert.equal(box.of('a').pending, undefined)
  assert.equal(box.of('a').draft, 'Hello\nand more')
  assert.equal(saved.get('a'), 'Hello\nand more')
  assert.equal(box.of('a').problem, 'Not running.')
})

test('a ready-made message is sent without touching what is typed, and comes to the box if it fails', async () => {
  const sent = setup()
  sent.box.write('a', 'half a thought')
  await sent.box.send('a', context, 'What can you do?')
  assert.equal(sent.sent[0]?.fields.text, 'What can you do?')
  assert.equal(sent.box.of('a').draft, 'half a thought')
  const failed = setup({ acted: { ok: false, why: 'Not running.' } })
  await failed.box.send('a', context, 'What can you do?')
  assert.equal(failed.box.of('a').draft, 'What can you do?')
})

test('a failed send leaves the earlier message that is still waiting', async () => {
  let answer: { ok: true } | { ok: false; why: string } = { ok: true }
  const box = createOutbox({ most: 10, upload: async () => ({ ref: 'r' }), act: async () => answer, load: () => undefined, save: () => {} })
  box.write('a', 'first')
  await box.send('a', context)
  answer = { ok: false, why: 'Not running.' }
  box.write('a', 'second')
  await box.send('a', context)
  assert.equal(box.of('a').pending?.text, 'first')
})

test('the first message of a chat stays on screen when its session appears, until the chat shows it', () => {
  for (const none of ['', undefined]) {
    const first = { text: 'Hello', session: none, askedAt: 0 }
    assert.equal(stillPending(first, { session: none, asked: 0 }), first)
    assert.equal(stillPending(first, { session: 's1', asked: 0 }), first)
    assert.equal(stillPending(first, { session: 's1', asked: 1 }), undefined)
  }
  const later = { text: 'More', session: 's1', askedAt: 2 }
  assert.equal(stillPending(later, { session: 's1', asked: 2 }), later)
  assert.equal(stillPending(later, { session: 's2', asked: 0 }), undefined)
  assert.equal(stillPending(undefined, { session: 's1', asked: 0 }), undefined)
})

test('a message that could not reach Kage keeps its words, and its error goes once Kage is back', async () => {
  const { box, sent } = setup({ acted: { ok: false, why: 'No connection.', unreached: true } });
  box.write('a', 'Refund it');
  await box.send('a', context);
  assert.equal(box.of('a').draft, 'Refund it');
  assert.equal(box.of('a').problem, 'No connection.');
  box.reached();
  assert.equal(box.of('a').problem, undefined);
  assert.equal(box.of('a').draft, 'Refund it');
  assert.equal(sent.length, 1);
});

test('an error Kage itself gave stays when the connection comes back', async () => {
  const { box } = setup({ acted: { ok: false, why: 'That message is too long.' } });
  box.write('a', 'Long');
  await box.send('a', context);
  box.reached();
  assert.equal(box.of('a').problem, 'That message is too long.');
});

test('a chat whose message did not go says so from the list, until it is sent', async () => {
  const { box } = setup({ acted: { ok: false, why: 'Kage is busy.' } });
  box.write('a', 'Refund it');
  await box.send('a', context);
  assert.equal(box.unsent('a'), true);
  assert.equal(box.unsent('b'), false);
  box.reached();
  assert.equal(box.unsent('a'), true);
  box.write('a', '');
  assert.equal(box.unsent('a'), false);
  box.write('b', 'Half a thought');
  box.setProblem('b', 'Could not stop.');
  assert.equal(box.unsent('b'), false);
});

test('sending the same words again after a lost reply is the same message, and anything else is a new one', async () => {
  const lost = { ok: false, why: 'No connection.', unreached: true } as const;
  const { box, ids } = setup({ replies: [lost, lost, { ok: true }, { ok: true }, lost, { ok: true }, { ok: false, why: 'Refused.' }, { ok: true }] });
  const say = async (text: string) => { box.write('a', text); await box.send('a', context); };
  for (const text of ['Refund it', 'Refund it', 'Refund it', 'Refund it', 'Ship it', 'Ship it today', 'Stop', 'Stop']) await say(text);
  assert.equal(typeof ids[0], 'string');
  assert.deepEqual(ids.map(id => ids.indexOf(id)), [0, 0, 0, 3, 4, 5, 6, 7]);
});

test('a lost message is sent again as itself only in its own chat', async () => {
  const { box, ids } = setup({ replies: [{ ok: false, why: 'No connection.', unreached: true }] });
  for (const chat of ['a', 'b']) { box.write(chat, 'Refund it'); await box.send(chat, context); }
  assert.notEqual(ids[0], ids[1]);
});

test('a lost message is still the same message after the page is loaded again', async () => {
  const lost = { ok: false, why: 'No connection.', unreached: true } as const, saved = new Map<string, string>();
  const before = setup({ replies: [lost], saved }), after = () => setup({ saved });
  before.box.write('a', 'Refund it');
  await before.box.send('a', context);
  const next = after();
  assert.equal(next.box.of('a').draft, 'Refund it');
  await next.box.send('a', context);
  assert.equal(next.ids[0], before.ids[0]);
  assert.deepEqual([...saved], []);
});

test('the same words are a new message once the box was cleared, or ten minutes after the reply was lost', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const lost = { ok: false, why: 'No connection.', unreached: true } as const;
  const { box, ids } = setup({ replies: [lost, { ok: true }, lost, lost, { ok: true }] });
  const say = async () => { box.write('a', 'yes'); await box.send('a', context); };
  await say(); box.write('a', ''); await say();
  await say(); t.mock.timers.tick(9 * 60_000); await say(); t.mock.timers.tick(9 * 60_000); await say();
  assert.deepEqual(ids.map(id => ids.indexOf(id)), [0, 1, 2, 2, 4]);
});

const old = [{ at: 1, text: 'ok' }, { at: 2, text: 'old two' }]
const chat = (...since: string[]) => [...old, ...since.map((text, i) => ({ at: 3 + i, text }))]
const seenIn = (box: ReturnType<typeof setup>['box'], asks: Ask[]) => stillWaiting(box.of('a'), { session: 's1', asks }).map(m => m.text)
async function sentAll(box: ReturnType<typeof setup>['box'], texts: string[], asks = old) {
  for (const text of texts) { box.write('a', text); await box.send('a', { asks, asked: asks.at(-1)?.at ?? 0, session: 's1' }) }
}

test('messages sent one after another while Kage is busy all stay on screen, in order, each until the chat shows it', async () => {
  const { box } = setup()
  await sentAll(box, ['first', 'second'])
  assert.deepEqual(seenIn(box, chat()), ['first', 'second'])
  assert.deepEqual(seenIn(box, chat('first')), ['second'])
  await sentAll(box, ['third'], chat('first'))
  assert.deepEqual([box.of('a').earlier?.length, seenIn(box, chat('first'))], [1, ['second', 'third']])
  assert.deepEqual(seenIn(box, chat('first', 'second')), ['third'])
  assert.deepEqual(seenIn(box, chat('first', 'second', 'third')), [])
})

test('messages the chat shows as one leave together, and a short word inside another message is not taken for it', async () => {
  const { box } = setup()
  await sentAll(box, ['first', 'second', 'ok'])
  assert.deepEqual(seenIn(box, chat('first\nsecond')), ['ok'])
  assert.deepEqual(seenIn(box, chat('first\nsecond', 'ok')), [])
  assert.deepEqual(seenIn(box, chat('look here')), ['second', 'ok'])
})

test('the same words sent twice wait twice, also once more is sent after the first is read', async () => {
  const { box } = setup()
  await sentAll(box, ['ok', 'ok'])
  assert.deepEqual(seenIn(box, chat('ok')), ['ok'])
  await sentAll(box, ['and this'], chat('ok'))
  assert.deepEqual(seenIn(box, chat('ok')), ['ok', 'and this'])
  assert.deepEqual(seenIn(box, chat('ok', 'ok')), ['and this'])
})

test('loading older messages, or fewer, does not change what waits', async () => {
  const { box } = setup()
  await sentAll(box, ['first', 'second'])
  const older = Array.from({ length: 9 }, (_, i) => ({ at: i / 10, text: `older ${i}` }))
  assert.deepEqual(seenIn(box, [...older, ...chat('first')]), ['second'])
  assert.deepEqual(seenIn(box, chat('first', 'second').slice(-2)), [])
})

test('sending only a photo leaves the messages that wait', async () => {
  const { box, uploads } = setup()
  await sentAll(box, ['first', 'second'])
  box.addFiles('a', [photo()])
  const sending = box.send('a', { asks: old, asked: 2, session: 's1' })
  uploads[0]?.({ ref: 'r1' })
  await sending
  assert.deepEqual(seenIn(box, old), ['first', 'second'])
})

test('the messages that wait stay while the newest is still going out, and a failed one takes only itself off', async () => {
  const { box } = setup({ replies: [{ ok: true }, { ok: true }, { ok: false, why: 'Not running.' }] })
  await sentAll(box, ['first', 'second'])
  const third = sentAll(box, ['third'])
  assert.deepEqual(seenIn(box, old), ['first', 'second', 'third'])
  await third
  assert.deepEqual(seenIn(box, old), ['first', 'second'])
  assert.equal(box.of('a').draft, 'third')
})

test('a send made from an older view of the chat does not take a waiting message for one already read', async () => {
  const { box } = setup()
  await sentAll(box, ['ok'], chat('ok'))
  await sentAll(box, ['more'], old)
  assert.deepEqual(seenIn(box, chat('ok')), ['ok', 'more'])
})

test('a read message is forgotten for good, and one still unread or still going out is kept', async () => {
  const { box } = setup()
  const loaded = (asks: Ask[]) => ({ session: 's1', asks })
  await sentAll(box, ['first', 'second'])
  box.forgetRead('a', loaded(chat('first')))
  assert.deepEqual(seenIn(box, chat('first')), ['second'])
  box.forgetRead('a', loaded(chat('first', 'second')))
  assert.deepEqual(seenIn(box, []), [])
  const third = sentAll(box, ['third'])
  box.forgetRead('a', loaded(chat('third')))
  assert.deepEqual(seenIn(box, old), ['third'])
  await third
})

test('a message held for the terminal still waits when other words are typed there', async () => {
  const { box } = setup({ acted: { ok: true, held: true } })
  await sentAll(box, ['mine'])
  box.forgetRead('a', { session: 's1', asks: chat('typed in the terminal') })
  assert.deepEqual(seenIn(box, chat('typed in the terminal')), ['mine'])
  assert.deepEqual(seenIn(box, chat('typed in the terminal', 'mine')), [])
})

test('a message is forgotten only when the chat shows its own words, never because another one came', async () => {
  const { box } = setup()
  await sentAll(box, ['mine'])
  box.forgetRead('a', { session: 's1', asks: chat('from my phone') })
  assert.equal(box.of('a').pending?.text, 'mine')
})

test('the place in a chat is its newest message, or its newest step when no message is loaded', () => {
  assert.equal(placeIn([{ at: 5 }, { at: 9 }], [{ at: 7, text: 'b' }, { at: 4, text: 'a' }]), 7)
  assert.equal(placeIn([{ at: 5 }, { at: 9 }], []), 9)
  assert.equal(placeIn([], []), 0)
})

test('a file pasted while a message sends is still there for the next one', async () => {
  const { box, uploads, sent } = setup();
  box.write('a', 'First');
  box.addFiles('a', [photo()]);
  const sending = box.send('a', context);
  box.addFiles('a', [new File(['x'], 'second.txt')]);
  assert.equal(box.holdsFiles(), true);
  uploads[0]?.({ ref: 'r1' });
  await sending;
  assert.deepEqual(sent[0]?.fields.refs, ['r1']);
  assert.deepEqual(box.of('a').held.files.map(f => f.name), ['second.txt']);
  assert.equal(box.of('a').held.sending, false);
});

test('removing the file that could not attach takes its error away, and removing another file keeps it', async () => {
  const { box, uploads } = setup();
  box.write('a', 'Look');
  box.addFiles('a', [photo(), photo()]);
  const sending = box.send('a', context);
  uploads[0]?.({ why: 'It broke.' });
  await sending;
  box.removeFile('a', 1);
  assert.match(box.of('a').problem ?? '', /Could not attach/);
  assert.equal(box.unsent('a'), true);
  box.removeFile('a', 0);
  assert.equal(box.of('a').problem, undefined);
  assert.equal(box.unsent('a'), false);
});

test('the chats that have something unsent stay the same value while a person types', async () => {
  const { box } = setup({ acted: { ok: false, why: 'No.' } });
  box.write('a', 'One');
  assert.equal(box.unsentKeys(), '');
  await box.send('a', context);
  const failed = box.unsentKeys();
  assert.equal(failed, 'a');
  box.write('b', 'typing');
  box.write('a', 'One more');
  assert.equal(box.unsentKeys(), failed);
});
