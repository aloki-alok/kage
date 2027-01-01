const SHELL = 'kage-shell-1';
const PATIENCE_MS = 4000;
const ASSET = /\/assets\/[\w.-]+/g;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

const isAsset = path => path.startsWith('/assets/');
const pathOf = request => new URL(request.url).pathname;

async function keep(path) {
  const shell = await caches.open(SHELL);
  if (await shell.match(path)) return;
  const reply = await fetch(path);
  if (!reply.ok) throw new Error(`Kage has no ${path}`);
  await shell.put(path, reply);
}

async function keepPage(reply) {
  const html = await reply.clone().text(), assets = html.match(ASSET) ?? [];
  if (!assets.length) return;
  const shell = await caches.open(SHELL), old = await shell.match('/');
  await Promise.all(assets.map(keep));
  await shell.put('/', reply);
  if (!old || await old.text() === html) return;
  for (const entry of await shell.keys()) if (isAsset(pathOf(entry)) && !assets.includes(pathOf(entry))) await shell.delete(entry);
}

async function fromComputer(request, path, event) {
  const reply = await fetch(request);
  if (!reply.ok || reply.redirected) return reply;
  const copy = reply.clone();
  event.waitUntil(path === '/' ? keepPage(copy) : caches.open(SHELL).then(shell => shell.put(path, copy)));
  return reply;
}

const patience = () => new Promise(done => setTimeout(() => done({}), PATIENCE_MS));

async function answer(request, path, event) {
  const kept = async () => (await caches.open(SHELL)).match(path);
  const own = isAsset(path) ? await kept() : undefined;
  if (own) return own;
  const live = fromComputer(request, path, event).then(reply => ({ reply }), error => ({ error }));
  const { reply } = await Promise.race([live, patience()]);
  if (reply && reply.status < 500) return reply;
  return await kept() ?? (await live).reply ?? Response.error();
}

self.addEventListener('fetch', event => {
  const { request } = event, { origin, pathname } = new URL(request.url);
  if (request.method !== 'GET' || origin !== self.location.origin || pathname.startsWith('/api/')) return;
  event.respondWith(answer(request, request.mode === 'navigate' ? '/' : pathname, event));
});

self.addEventListener('message', event => {
  if (event.data?.keep) event.waitUntil(Promise.all(event.data.keep.filter(isAsset).map(keep)).then(() => fetch('/')).then(keepPage));
});

async function showAlert({ title, body, open, silent }) {
  const pages = await self.clients.matchAll({ type: 'window' });
  const quiet = silent || pages.some(page => page.visibilityState === 'visible');
  return self.registration.showNotification(title, { body, tag: open, silent: quiet, renotify: !quiet, icon: '/icon.png', data: { open } });
}

self.addEventListener('push', event => {
  event.waitUntil(showAlert(event.data.json()));
});

async function showChat(chat) {
  const [page] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  if (!page) return self.clients.openWindow(chat ? `/?tapped=${encodeURIComponent(chat)}` : '/');
  await page.focus();
  page.postMessage({ openChat: chat });
}

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(showChat(event.notification.data?.open));
});
