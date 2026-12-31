import { test } from 'node:test';
import assert from 'node:assert/strict';
import { askToNotify, notify, notifyPermission, testNotify, type Banner } from '../alerts.ts';

const banner = (title: string, open?: string): Banner => ({ title, body: 'body', sound: false, buttons: [], threadId: open ?? 'kage', ...(open && { open }) });

test('the Mac test uses the native bridge even without web notifications and regular alerts wait for background', async () => {
  const sent: unknown[] = [];
  let focused = true;
  Object.assign(globalThis, {
    window: { __TAURI__: { core: { invoke: async (cmd: string, args: unknown) => { sent.push([cmd, args]); } } } },
    document: { hasFocus: () => focused },
    Notification: undefined,
  });
  assert.equal(notifyPermission(), 'native');
  await testNotify();
  notify(banner('title', 'dm'));
  assert.equal(sent.length, 1);
  notify(banner('reply', 'dm'), 'dm');
  assert.equal(sent.length, 1);
  notify(banner('reply', 'dm'), 'mac:other');
  assert.deepEqual(sent.pop(), ['alert', { plan: banner('reply', 'dm') }]);
  focused = false;
  notify(banner('title', 'dm'));
  assert.deepEqual(sent[1], ['alert', { plan: banner('title', 'dm') }]);
});

test('the browser respects permission and a click opens the intended chat', async () => {
  const clicks: string[] = [];
  const sent: BrowserNotice[] = [];
  class BrowserNotice {
    static permission = 'denied';
    static requestPermission = async () => BrowserNotice.permission;
    onclick?: () => void;
    constructor() { sent.push(this); }
  }
  Object.assign(globalThis, {
    window: { focus: () => clicks.push('focus'), kageOpenChat: (key: string) => clicks.push(key) },
    document: { hasFocus: () => false }, Notification: BrowserNotice,
  });
  assert.equal(await askToNotify(), false);
  notify(banner('title'));
  assert.equal(sent.length, 0);
  BrowserNotice.permission = 'granted';
  assert.equal(await askToNotify(), true);
  notify(banner('title', 'mac:test'));
  sent[0]!.onclick?.();
  assert.deepEqual(clicks, ['focus', 'mac:test']);
});

test('the welcome test sends one banner after browser permission and none on denial', async () => {
  const { requestTest } = await import('../alerts.ts')
  let sent = 0
  class Notice {
    static permission = 'default'
    static requestPermission = async () => Notice.permission = 'granted'
    constructor() { sent++ }
  }
  Object.assign(globalThis, { window: {}, Notification: Notice })
  assert.equal(await requestTest(), true)
  assert.equal(sent, 1)
  Notice.permission = 'denied'
  Notice.requestPermission = async () => 'denied'
  assert.equal(await requestTest(), false)
  assert.equal(sent, 1)
})

test('native setup reads without prompting, requests only on click and checks permission before a banner', async () => {
  const { notificationStatus, openNotificationSettings, requestTest } = await import('../alerts.ts')
  const calls: string[] = []
  let state = 'denied'
  Object.assign(globalThis, { window: { __TAURI__: { core: { invoke: async (cmd: string, args: { request?: boolean }) => {
    calls.push(args.request ? 'prompt' : cmd)
    return state
  } } } } })
  assert.equal(await notificationStatus(), 'denied')
  assert.equal(await requestTest(), false)
  assert.equal(await openNotificationSettings(), true)
  state = 'granted'
  assert.equal(await requestTest(), true)
  assert.deepEqual(calls, ['notification_status', 'prompt', 'notification_settings', 'prompt', 'alert'])
})

test('the test banner speaks as the name the assistant was given', async () => {
  const { requestTest } = await import('../alerts.ts')
  const sent: { title: string; body: string }[] = []
  class Notice {
    static permission = 'granted'
    constructor(title: string, o: { body: string }) { sent.push({ title, body: o.body }) }
  }
  Object.assign(globalThis, { window: {}, Notification: Notice })
  await requestTest('sol')
  assert.deepEqual(sent, [{ title: 'Test from sol', body: 'sol tells you like this when it needs you.' }])
})

test('where the page has a service worker, the notification goes through it, because a phone refuses the other way', async () => {
  const shown: unknown[] = [];
  class Phone { static permission = 'granted'; constructor() { throw new TypeError('Illegal constructor'); } }
  const had = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { serviceWorker: { getRegistration: async () => ({ active: {}, showNotification: async (...a: unknown[]) => { shown.push(a); } }) } } });
  Object.assign(globalThis, { window: {}, Notification: Phone });
  try { assert.equal(await testNotify(), true); } finally { if (had) Object.defineProperty(globalThis, 'navigator', had); }
  assert.deepEqual(shown, [['Test from Kage', { body: 'Kage tells you like this when it needs you.', tag: 'kage', silent: true, data: { open: undefined } }]]);
});

test('a page opened by a tapped notification names its chat until that chat is open, even through a reload', async () => {
  const kept = new Map<string, string>(), page = { href: 'https://mac.example/?tapped=C0TEST1%3A1.1&open=chat%3Adm' };
  Object.assign(globalThis, {
    window: {}, location: page,
    sessionStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); }, removeItem: (k: string) => { kept.delete(k); } },
    history: { state: { kagePhone: 1 }, replaceState: (state: unknown, _: string, path: string) => { assert.deepEqual(state, { kagePhone: 1 }); page.href = new URL(path, page.href).href; } },
  });
  const loaded = async (visit: string) => (await import(`../alerts.ts?${visit}`) as typeof import('../alerts.ts')).notificationChat;
  const first = await loaded('first');
  assert.equal(await first(), 'C0TEST1:1.1');
  assert.equal(page.href, 'https://mac.example/?open=chat%3Adm');
  const reloaded = await loaded('reloaded');
  assert.equal(await reloaded(), 'C0TEST1:1.1');
  assert.equal(await reloaded('mac:other'), 'C0TEST1:1.1');
  assert.equal(await reloaded('C0TEST1:1.1'), undefined);
  assert.equal(await (await loaded('later'))(), undefined);
});
