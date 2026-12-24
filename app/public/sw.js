const SHELL = 'kage-shell-1';
const PATIENCE_MS = 4000;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

async function keepOnly(paths) {
  const shell = await caches.open(SHELL);
  await shell.addAll(['/', ...paths]);
  for (const { url } of await shell.keys()) {
    const { pathname } = new URL(url);
    if (pathname.startsWith('/assets/') && !paths.has(pathname)) await shell.delete(url);
  }
}

async function save(request, reply) {
  const shell = await caches.open(SHELL);
  await shell.put(request.mode === 'navigate' ? '/' : request, reply);
}

async function fromComputer(request, event) {
  const reply = await fetch(request);
  if (reply.ok && !reply.redirected) event.waitUntil(save(request, reply.clone()));
  return reply;
}

async function kept(request) {
  const shell = await caches.open(SHELL);
  return shell.match(request.mode === 'navigate' ? '/' : request);
}

const patience = () => new Promise(done => setTimeout(() => done({}), PATIENCE_MS));

async function answer(request, event) {
  const live = fromComputer(request, event).then(reply => ({ reply }), error => ({ error }));
  const { reply } = await Promise.race([live, patience()]);
  if (reply && reply.status < 500) return reply;
  return await kept(request) ?? (await live).reply ?? Response.error();
}

self.addEventListener('fetch', event => {
  const { request } = event, { origin, pathname } = new URL(request.url);
  if (request.method !== 'GET' || origin !== self.location.origin || pathname.startsWith('/api/')) return;
  event.respondWith(answer(request, event));
});

self.addEventListener('message', event => {
  if (Array.isArray(event.data?.assets)) event.waitUntil(keepOnly(new Set(event.data.assets)));
});
