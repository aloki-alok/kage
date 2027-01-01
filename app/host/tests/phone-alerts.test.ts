import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setPreviews, writePref } from '../prefs.ts';
import { joinAlerts, stayJoined } from '../phone-alerts.ts';

type Kept = { options: { applicationServerKey: ArrayBuffer }; unsubscribe: () => Promise<boolean>; toJSON: () => object };
const bytes = (text: string) => new Uint8Array(Buffer.from(text)).buffer;

function phone(over: { permission?: string; kept?: string; refuse?: boolean; noPush?: boolean; noKey?: boolean; turnedAway?: boolean } = {}) {
  const did: string[] = [], sent: object[] = [];
  const made = (key: string): Kept => ({ options: { applicationServerKey: bytes(key) }, unsubscribe: async () => { did.push(`drop ${key}`); return true; }, toJSON: () => ({ endpoint: `https://push.example/${key}` }) });
  const pushManager = {
    getSubscription: async () => (over.kept ? made(over.kept) : null),
    subscribe: async (how: { applicationServerKey: string; userVisibleOnly: boolean }) => {
      if (over.refuse) throw new DOMException('no push service', 'AbortError');
      assert.equal(how.userVisibleOnly, true);
      did.push(`ask ${Buffer.from(how.applicationServerKey, 'base64url')}`);
      return made('new');
    },
  };
  Object.assign(globalThis, { window: { ...!over.noPush && { PushManager: class {} } }, Notification: { permission: over.permission ?? 'granted' } });
  Object.defineProperty(globalThis, 'navigator', { value: { serviceWorker: { ready: Promise.resolve({ pushManager }) } }, configurable: true });
  const door = {
    key: async () => over.noKey ? undefined : Buffer.from('new').toString('base64url'),
    join: async (address: object) => { sent.push(address); return !over.turnedAway; },
  };
  return { did, sent, door };
}

test('a phone that allows notifications gives Kage its address, and keeps the one it has', async () => {
  const fresh = phone();
  assert.equal(await joinAlerts(fresh.door), true);
  assert.deepEqual([fresh.did, fresh.sent], [['ask new'], [{ endpoint: 'https://push.example/new', previews: true }]]);
  const kept = phone({ kept: 'new' });
  assert.equal(await joinAlerts(kept.door), true);
  assert.deepEqual([kept.did, kept.sent.length], [[], 1]);
});

test('a phone paired with a new computer drops the address made for the old one', async () => {
  const moved = phone({ kept: 'old' });
  assert.equal(await joinAlerts(moved.door), true);
  assert.deepEqual(moved.did, ['drop old', 'ask new']);
});

test('a phone that did not allow notifications, or has no push service, is not signed up', async () => {
  for (const over of [{ permission: 'default' }, { permission: 'denied' }, { noPush: true }, { refuse: true }]) {
    const { door, sent } = phone(over);
    assert.equal(await joinAlerts(door), false, JSON.stringify(over));
    assert.deepEqual(sent, []);
  }
});

test('a phone that the computer turns away is not told that alerts reach it', async () => {
  assert.equal(await joinAlerts(phone({ turnedAway: true }).door), false);
});

test('a phone leaves its address alone when the computer has no key to give', async () => {
  const { door, did, sent } = phone({ kept: 'old', noKey: true });
  assert.equal(await joinAlerts(door), false);
  assert.deepEqual([did, sent], [[], []]);
});

test('a computer that fails to answer does not break the page', async () => {
  const { door } = phone();
  assert.equal(await joinAlerts({ ...door, key: async () => { throw new Error('no answer'); } }), false);
});

test('a phone signs up again each time Kage comes back to the front, until the page is left', async () => {
  const { door, sent } = phone({ kept: 'new' });
  const page = Object.assign(new EventTarget(), { hidden: false, visibilityState: 'visible' });
  Object.assign(globalThis, { document: page });
  const turn = async (hidden: boolean) => { Object.assign(page, { hidden, visibilityState: hidden ? 'hidden' : 'visible' }); page.dispatchEvent(new Event('visibilitychange')); await new Promise(done => setTimeout(done, 5)); return sent.length; };
  const leave = stayJoined(door);
  assert.deepEqual([await turn(true), await turn(false), await turn(true), await turn(false)], [1, 2, 2, 3]);
  leave();
  assert.equal(await turn(false), 3);
});

test('two parts of the page that sign up at once share one sign-up, and a later one is fresh', async () => {
  const { door, did, sent } = phone();
  assert.deepEqual(await Promise.all([joinAlerts(door), joinAlerts(door)]), [true, true]);
  assert.deepEqual([did, sent.length], [['ask new'], 1]);
  assert.equal(await joinAlerts(door), true);
  assert.equal(sent.length, 2);
});

test('only a change to previews sends the choice again, even during signup', async () => {
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => values.get(key), setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key),
  } });
  Object.assign(globalThis, { document: new EventTarget() });
  const { door, sent } = phone({ kept: 'new' });
  const leave = stayJoined({ ...door, join: async address => {
    const joined = await door.join(address);
    if (sent.length === 1) setPreviews(false);
    return joined;
  } });
  await new Promise(done => setImmediate(done));
  writePref('other', 'off');
  await new Promise(done => setImmediate(done));
  setPreviews(true);
  await new Promise(done => setImmediate(done));
  leave();
  assert.deepEqual(sent.map(item => 'previews' in item && item.previews), [true, false, true]);
});
