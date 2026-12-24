import { test } from 'node:test';
import assert from 'node:assert/strict';
import { doorCalls, phoneJoin, type Reply } from '../phone-join.ts';

const NOT_PAIRED: Reply = { status: 403, body: { error: 'not allowed' } };
const IN: Reply = { status: 200, body: { rows: [] } };
const ok = (body: object): Reply => ({ status: 200, body });
const ASKED = ok({ state: 'asked', secret: 's1', number: '482913', expiresAt: 9 });

function world(replies: Record<string, Reply | Reply[]> = {}, { home = true, kept = new Map<string, string>() } = {}) {
  const sent: string[] = [];
  const answers: Record<string, Reply | Reply[]> = { health: NOT_PAIRED, ask: ASKED, claim: ok({ state: 'waiting' }), ...replies };
  const take = (name: string): Reply => {
    const queued = answers[name]!;
    if (!Array.isArray(queued)) return queued;
    return queued.length > 1 ? queued.shift()! : queued[0]!;
  };
  const join = phoneJoin({
    probe: async () => { sent.push('health'); return take('health'); },
    ask: async () => { sent.push('ask'); return take('ask'); },
    claim: async secret => { sent.push(`claim ${secret}`); return take('claim'); },
    keep: { read: key => kept.get(key), write: (key, value) => void (value === undefined ? kept.delete(key) : kept.set(key, value)) },
    home, os: 'iphone', online: () => true,
  });
  return { join, sent, answers, kept };
}

const shown = async (w: ReturnType<typeof world>) => { await w.join.tick(); return w.join.state(); };
const screen = async (w: ReturnType<typeof world>) => {
  const state = await shown(w);
  assert.equal(state.kind, 'screen');
  return state.kind === 'screen' ? state.screen : undefined!;
};

test('a phone already signed in goes straight to Kage', async () => {
  const w = world({ health: IN });
  assert.deepEqual(await shown(w), { kind: 'in' });
});

test('a new phone asks once, shows its number, waits, and is all set', async () => {
  const w = world({ claim: [ok({ state: 'waiting' }), ok({ state: 'paired' })] });
  assert.equal((await screen(w)).number, '482913');
  assert.equal((await screen(w)).id, 'number');
  assert.equal((await screen(w)).id, 'all-set');
  assert.equal((await screen(w)).id, 'all-set');
  assert.deepEqual(w.sent, ['health', 'ask', 'claim s1', 'claim s1']);
  w.join.act('start');
  assert.deepEqual(w.join.state(), { kind: 'in' });
});

test('in a browser tab it says to add Kage to the home screen and asks nothing', async () => {
  const w = world({}, { home: false });
  assert.equal((await screen(w)).id, 'add');
  assert.deepEqual(w.sent, ['health']);
});

test('a reloaded page keeps its number', async () => {
  const kept = new Map<string, string>();
  await world({}, { kept }).join.tick();
  const again = world({}, { kept });
  assert.equal((await screen(again)).number, '482913');
  assert.deepEqual(again.sent, ['claim s1']);
});

test('each end of a number has its screen, and a new number can be asked for', async () => {
  for (const [state, id] of [['expired', 'expired'], ['too-many-tries', 'locked'], ['window-closed', 'closed'], ['refused', 'closed']] as const) {
    const w = world({ claim: ok({ state }) });
    await screen(w);
    assert.equal((await screen(w)).id, id, state);
    assert.equal((await screen(w)).id, id, `${state} stays`);
  }
  const w = world({ claim: ok({ state: 'expired' }) });
  await screen(w);
  await screen(w);
  w.join.act('new-number');
  assert.equal((await screen(w)).id, 'number');
});

test('a closed window, three phones waiting and another account are said plainly', async () => {
  assert.equal((await screen(world({ ask: ok({ state: 'window-closed' }) }))).id, 'closed');
  assert.equal((await screen(world({ ask: ok({ state: 'busy' }) }))).id, 'busy');
  assert.equal((await screen(world({ ask: ok({ state: 'too-many-tries' }) }))).id, 'locked');
  const other = world({ health: { status: 403, body: { code: 'other-account', error: 'x' } } });
  assert.equal((await screen(other)).id, 'other-account');
});

test('a phone that is told why shows the sentence the computer sent, and it moves on when that ends', async () => {
  const stuck: Reply = { status: 503, body: { code: 'phones-stuck', error: 'Phones are not working on your computer.' } };
  const w = world({ health: [stuck, NOT_PAIRED] });
  const first = await screen(w);
  assert.equal(first.id, 'phones-stuck');
  assert.equal(first.lead, 'Phones are not working on your computer.');
  assert.equal((await screen(w)).id, 'number');
});

test('an unreachable computer keeps the number and comes back', async () => {
  const w = world({ claim: [{ status: 'closed' }, ok({ state: 'waiting' })] });
  await screen(w);
  assert.equal((await screen(w)).id, 'unreachable');
  assert.equal((await screen(w)).number, '482913');
  assert.equal((await screen(world({ health: { status: 'closed' } }))).id, 'unreachable');
});

test('a phone removed on the computer is told so and asks only when the person says', async () => {
  const kept = new Map<string, string>();
  await world({ health: IN }, { kept }).join.tick();
  const w = world({ claim: [ok({ state: 'unknown' }), ok({ state: 'unknown' }), ok({ state: 'waiting' })] }, { kept });
  assert.equal((await screen(w)).id, 'removed');
  assert.equal((await screen(w)).id, 'removed');
  assert.deepEqual(w.sent, ['health', 'claim nobody', 'health', 'health', 'claim nobody', 'health']);
  w.join.act('new-number');
  assert.equal((await screen(w)).id, 'number');
});

test('a hub that is down is left to the app, not to these screens', async () => {
  assert.deepEqual(await shown(world({ health: { status: 503, body: { error: 'Kage is not running' } } })), { kind: 'in' });
});

test('the app can hand a phone back after it was in', async () => {
  const w = world({ health: [IN, NOT_PAIRED], claim: ok({ state: 'unknown' }) });
  await w.join.tick();
  assert.equal(await w.join.shut(), true);
  const state = w.join.state();
  assert.equal(state.kind === 'screen' && state.screen.id, 'removed');
  const fine = world({ health: IN });
  await fine.join.tick();
  assert.equal(await fine.join.shut(), false);
  assert.deepEqual(fine.join.state(), { kind: 'in' });
});

test('it keeps asking only on screens the computer can change', async () => {
  for (const [replies, polls] of [[{}, true], [{ health: { status: 503, body: { code: 'phones-off', error: 'x' } } }, true], [{ health: { status: 'closed' } }, true], [{ ask: ok({ state: 'window-closed' }) }, false], [{ claim: ok({ state: 'paired' }) }, true]] as const) {
    const w = world(replies);
    await w.join.tick();
    assert.equal(w.join.polls(), polls, JSON.stringify(replies));
  }
  const paired = world({ claim: ok({ state: 'paired' }) });
  await paired.join.tick();
  await paired.join.tick();
  assert.equal(paired.join.polls(), false);
  const tab = world({}, { home: false });
  await tab.join.tick();
  assert.equal(tab.join.polls(), false);
});

test('a phone that switches to the right account moves on by itself', async () => {
  const other: Reply = { status: 403, body: { code: 'other-account', error: 'x' } };
  const w = world({ health: [other, NOT_PAIRED] });
  assert.equal((await screen(w)).id, 'other-account');
  assert.equal((await screen(w)).number, '482913');
});

test('a number the computer has forgotten is replaced at once', async () => {
  const off: Reply = { status: 503, body: { code: 'phones-off', error: 'x' } };
  const again = ok({ state: 'asked', secret: 's2', number: '111111', expiresAt: 9 });
  const w = world({ ask: [ASKED, again], claim: [off, ok({ state: 'unknown' })] });
  assert.equal((await screen(w)).number, '482913');
  assert.equal((await screen(w)).id, 'phones-off');
  assert.equal((await screen(w)).number, '111111');
});

test('a new number asked for while the old one is being checked is not lost', async () => {
  let answer!: (reply: Reply) => void;
  const numbers = ['482913', '111111'];
  const kept = new Map<string, string>();
  const join = phoneJoin({
    probe: async () => NOT_PAIRED,
    ask: async () => ok({ state: 'asked', secret: `s${numbers.length}`, number: numbers.shift(), expiresAt: 9 }),
    claim: () => new Promise<Reply>(done => { answer = done; }),
    keep: { read: key => kept.get(key), write: (key, value) => void (value === undefined ? kept.delete(key) : kept.set(key, value)) },
    home: true, os: 'iphone', online: () => true,
  });
  await join.tick();
  const checking = join.tick();
  join.act('new-number');
  const next = join.tick();
  answer(ok({ state: 'waiting' }));
  await checking;
  await next;
  const state = join.state();
  assert.equal(state.kind === 'screen' && state.screen.number, '111111');
});

const BROKEN: Reply = { status: 500, body: { oops: true } };

test('an answer the phone does not know never leaves it blank, and it moves on by itself', async () => {
  const cases: Record<string, Reply[]>[] = [{ ask: [NOT_PAIRED, ASKED] }, { ask: [ok({ state: 'something-new' }), ASKED] }, { ask: [BROKEN, ASKED] }, { health: [BROKEN, NOT_PAIRED] }];
  for (const replies of cases) {
    const w = world(replies);
    const first = await screen(w);
    assert.equal(first.id, 'shut', JSON.stringify(replies));
    assert.equal(first.main?.label, 'Try again');
    assert.equal(w.join.polls(), true);
    assert.equal((await screen(w)).id, 'number');
  }
});

test('a bare refusal is not read as removed, keeps the paired mark, and comes back by itself', async () => {
  const kept = new Map<string, string>();
  await world({ health: IN }, { kept }).join.tick();
  const w = world({ health: [NOT_PAIRED, IN], claim: NOT_PAIRED }, { kept });
  const first = await screen(w);
  assert.equal(first.id, 'shut');
  assert.doesNotMatch(`${first.title} ${first.lead}`, /removed|no longer/);
  assert.equal(kept.size, 1);
  assert.deepEqual(await shown(w), { kind: 'in' });
});

test('a door that opened again between the two questions is not read as removed', async () => {
  const kept = new Map<string, string>();
  await world({ health: IN }, { kept }).join.tick();
  const w = world({ health: [NOT_PAIRED, IN], claim: ok({ state: 'unknown' }) }, { kept });
  assert.deepEqual(await shown(w), { kind: 'in' });
});

test('a refused claim keeps the number for when the computer lets the phone in again', async () => {
  const w = world({ claim: [NOT_PAIRED, ok({ state: 'waiting' })] });
  await screen(w);
  assert.equal((await screen(w)).id, 'shut');
  assert.equal((await screen(w)).number, '482913');
});

test('a request that never answers counts as out of reach', async t => {
  const real = globalThis.fetch, awake = setInterval(() => undefined, 1000);
  t.after(() => { globalThis.fetch = real; clearInterval(awake); });
  globalThis.fetch = (_, init) => new Promise((_done, fail) => init?.signal?.addEventListener('abort', () => fail(init.signal?.reason)));
  const calls = doorCalls(20);
  assert.deepEqual(await calls.probe(), { status: 'closed' });
  assert.deepEqual(await calls.ask(), { status: 'closed' });
  assert.deepEqual(await calls.claim('s'), { status: 'closed' });
});

test('a computer that answers for a stopped Kage says so, and never that it refused the phone', async () => {
  for (const kept of [new Map<string, string>(), new Map([['kage.phonePaired', '1']])]) {
    for (const home of [true, false]) {
      const w = world({ health: { status: 502, body: null } }, { home, kept });
      assert.equal((await screen(w)).id, 'stopped');
      assert.equal(w.join.polls(), true);
      w.answers.health = IN;
      assert.deepEqual(await shown(w), { kind: 'in' });
    }
  }
});
