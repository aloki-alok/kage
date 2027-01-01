import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const HOME = 'https://mac.example';
const page = (hash: string) => `<script type="module" src="/assets/index-${hash}.js"></script>`;
type Heard = (event: object) => void;
type Computer = (path: string) => Promise<Response>;

function worker(computer: Computer, pages: object[] = [], opened: string[] = []) {
  const files = new Map<string, string>(), heard = new Map<string, Heard>(), asked: string[] = [], shown: { title: string; tag?: string; silent?: boolean; renotify?: boolean; data?: { open?: string } }[] = [];
  const at = (key: string | { url: string }) => new URL(typeof key === 'string' ? key : key.url, HOME).pathname;
  const shell = {
    match: async (key: string | { url: string }) => (files.has(at(key)) ? new Response(files.get(at(key))) : undefined),
    put: async (key: string | { url: string }, reply: Response) => { files.set(at(key), await reply.text()); },
    delete: async (key: string | { url: string }) => files.delete(at(key)),
    keys: async () => [...files.keys()].map(path => ({ url: HOME + path })),
  };
  const call = (request: string | { url: string }) => { asked.push(at(request)); return computer(at(request)); };
  vm.runInNewContext(readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8'), {
    caches: { open: async () => shell }, fetch: call, Response, URL, URLSearchParams, Set, Promise, setTimeout: (run: () => void) => setTimeout(run, 5),
    self: { registration: { showNotification: async (title: string, how: object) => { shown.push({ title, ...how }); } }, location: { origin: HOME }, clients: { claim() {}, matchAll: async () => pages, openWindow: async (path: string) => { opened.push(path); } }, skipWaiting() {}, addEventListener: (name: string, run: Heard) => heard.set(name, run) },
  });
  async function open(path: string, mode = 'no-cors', method = 'GET') {
    const after: Promise<unknown>[] = [];
    let reply: Promise<Response> | undefined;
    heard.get('fetch')!({ request: { url: HOME + path, mode, method }, respondWith: (r: Promise<Response>) => { reply = r; }, waitUntil: (p: Promise<unknown>) => after.push(p) });
    const answer = await reply;
    const text = await answer?.text();
    await Promise.allSettled(after);
    return { taken: reply !== undefined, status: answer?.status, text };
  }
  async function tap(chat?: string) {
    let after: Promise<unknown> | undefined;
    heard.get('notificationclick')!({ notification: { close() {}, data: { open: chat } }, waitUntil: (p: Promise<unknown>) => { after = p; } });
    await after;
  }
  async function push(alert: object) {
    let after: Promise<unknown> | undefined;
    heard.get('push')!({ data: { json: () => alert }, waitUntil: (p: Promise<unknown>) => { after = p; } });
    await after;
  }
  return { files, asked, open, tap, push, shown };
}

const serving = (hash: string): Computer => async path => (path === '/' ? new Response(page(hash)) : path === `/assets/index-${hash}.js` ? new Response(`code ${hash}`) : new Response('no such file', { status: 404 }));

test('a page kept on the phone still finds its own script after the computer moved to a new build', async () => {
  let now = serving('old');
  const { open } = worker(path => now(path));
  await open('/', 'navigate');
  now = path => (path === '/' ? new Promise(() => {}) : serving('new')(path));
  const shown = await open('/', 'navigate');
  assert.equal(shown.text, page('old'));
  assert.equal((await open('/assets/index-old.js')).text, 'code old');
});

test('the newest page is shown whenever the computer answers, and the old files go', async () => {
  let now = serving('old');
  const { open, files } = worker(path => now(path));
  await open('/', 'navigate');
  now = serving('new');
  assert.equal((await open('/', 'navigate')).text, page('new'));
  assert.deepEqual([...files.keys()].sort(), ['/', '/assets/index-new.js']);
});

test('a new page is kept only once all its files are here', async () => {
  let now = serving('old');
  const { open, files } = worker(path => now(path));
  await open('/', 'navigate');
  now = async path => { if (path === '/') return new Response(page('new')); throw new TypeError('signal lost'); };
  await open('/', 'navigate');
  assert.equal(files.get('/'), page('old'));
  assert.equal(files.get('/assets/index-old.js'), 'code old');
});

test('chats, answers and anything sent never pass through the phone’s own copy', async () => {
  const { open, asked } = worker(serving('old'));
  assert.equal((await open('/api/chat?key=main')).taken, false);
  assert.equal((await open('/api/act/tell', 'cors', 'POST')).taken, false);
  assert.deepEqual(asked, []);
});

test('a page that is not Kage, such as a hotel sign-in, is never kept', async () => {
  const { open, files } = worker(async () => new Response('<p>Sign in to this network</p>'));
  await open('/', 'navigate');
  assert.deepEqual([...files.keys()], []);
});

test('a tap on a notification opens its chat, on the page that is open or on a new one', async () => {
  const did: unknown[] = [], opened: string[] = [];
  const page = { focus: async () => { did.push('focus'); }, postMessage: (m: { openChat?: string }) => { did.push(m.openChat); } };
  await worker(serving('a'), [page], opened).tap('mac:test');
  assert.deepEqual([did, opened], [['focus', 'mac:test'], []]);
  await worker(serving('a'), [], opened).tap('C0TEST1:1.1&x=y');
  assert.equal(new URL(opened[0]!, HOME).searchParams.get('tapped'), 'C0TEST1:1.1&x=y');
  await worker(serving('a'), [], opened).tap();
  assert.equal(opened[1], '/');
});

test('an alert that reaches a closed app is shown, one per chat, and tapping it opens that chat', async () => {
  const opened: string[] = [], { push, tap, shown } = worker(serving('old'), [], opened);
  await push({ title: 'Kage needs your yes', body: 'Review the request in Kage.', open: 'mac:1', silent: false });
  assert.deepEqual(shown.map(({ title, tag, silent, renotify }) => ({ title, tag, silent, renotify })), [{ title: 'Kage needs your yes', tag: 'mac:1', silent: false, renotify: true }]);
  await tap(shown[0]!.data!.open);
  assert.deepEqual(opened, ['/?tapped=mac%3A1']);
});

test('an alert makes no sound while Kage is already open in front of you, and a quiet one never does', async () => {
  const loud = { title: 'Kage needs your yes', body: 'x', open: 'mac:1', silent: false };
  for (const [visibilityState, silent] of [['visible', true], ['hidden', false]] as const) {
    const { push, shown } = worker(serving('new'), [{ visibilityState }]);
    await push(loud);
    assert.deepEqual([shown[0]!.silent, shown[0]!.renotify], [silent, !silent], visibilityState);
  }
  const { push, shown } = worker(serving('new'));
  await push({ ...loud, silent: true });
  assert.deepEqual([shown[0]!.silent, shown[0]!.renotify], [true, false]);
});
