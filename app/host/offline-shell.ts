const loadedAssets = () => performance.getEntriesByType('resource').map(entry => new URL(entry.name)).filter(url => url.origin === location.origin && url.pathname.startsWith('/assets/')).map(url => url.pathname);

export async function keepShell() {
  if (!('serviceWorker' in navigator) || !isSecureContext) return;
  navigator.serviceWorker.addEventListener('message', event => {
    const chat = (event.data as { openChat?: string } | null)?.openChat;
    if (chat) (window as { kageOpenChat?: (key: string) => void }).kageOpenChat?.(chat);
  });
  try {
    await navigator.serviceWorker.register('/sw.js');
    const { active } = await navigator.serviceWorker.ready;
    active?.postMessage({ keep: loadedAssets() });
  } catch (error) {
    console.error('Kage could not keep itself for offline use', error);
  }
}
