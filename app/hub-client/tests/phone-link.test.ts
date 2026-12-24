import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changePhones, lookAtPhones } from '../phone-link.ts';

const VIEW = { on: true, wanted: true, address: 'https://box.tail1.ts.net:8444', pairing: { state: 'no-phone', coming: false, triesLeft: 5, waiting: [] }, phones: [{ id: 'a', name: 'iPhone', addedAt: 1, seenAt: 2 }] };
type Asked = { path: string; method: string; body: unknown };

function answering(status: number, body: unknown) {
  const asked: Asked[] = [];
  globalThis.fetch = async (path, init) => {
    asked.push({ path: String(path), method: init?.method ?? 'GET', body: init?.body });
    return new Response(JSON.stringify(body), { status });
  };
  return asked;
}

test('the phone page reads the list and the pairing', async () => {
  const asked = answering(200, VIEW);
  assert.deepEqual(await lookAtPhones(), { ok: true, view: VIEW });
  assert.deepEqual(asked.map(a => [a.method, a.path]), [['GET', '/api/phone']]);
});

test('a change posts its fields and hands back the new view', async () => {
  const asked = answering(200, { ...VIEW, answer: { kind: 'wrong', left: 4 } });
  const got = await changePhones('allow', { number: '123456' });
  assert.equal(got.ok && got.view.answer?.kind, 'wrong');
  assert.deepEqual(asked, [{ path: '/api/phone/allow', method: 'POST', body: '{"number":"123456"}' }]);
});

test('a refusal says why, and an answer that is not a view is not taken for one', async () => {
  answering(409, { refused: 'Turn phones on first.' });
  const refused = await changePhones('open');
  assert.equal(refused.ok, false);
  assert.match(refused.ok ? '' : refused.why, /Turn phones on/);
  answering(200, { on: 'yes' });
  assert.equal((await lookAtPhones()).ok, false);
  assert.equal((await changePhones('on')).ok, false);
});

test('a closed app, a lost sign-in and a failed read each say what happened', async () => {
  globalThis.fetch = async () => { throw new TypeError('no connection') };
  const closed = await lookAtPhones();
  answering(401, {});
  const signedOut = await lookAtPhones();
  answering(500, {});
  const failed = await lookAtPhones();
  assert.deepEqual([closed, signedOut, failed].map(r => r.ok), [false, false, false]);
  assert.equal(new Set([closed, signedOut, failed].map(r => r.ok ? '' : r.why)).size, 3);
});

test('a view needs on, phones and a list of who waits', async () => {
  for (const body of [null, [], { ...VIEW, on: 1 }, { ...VIEW, phones: {} }, { ...VIEW, pairing: null }, { ...VIEW, pairing: { waiting: 0 } }]) {
    answering(200, body);
    assert.equal((await lookAtPhones()).ok, false, JSON.stringify(body));
  }
});
