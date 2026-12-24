const loadedAssets = () => performance.getEntriesByType('resource').map(entry => new URL(entry.name)).filter(url => url.origin === location.origin && url.pathname.startsWith('/assets/')).map(url => url.pathname);

export async function keepShell() {
  if (!('serviceWorker' in navigator) || !isSecureContext) return;
  try {
    await navigator.serviceWorker.register('/sw.js');
    const { active } = await navigator.serviceWorker.ready;
    active?.postMessage({ assets: loadedAssets() });
  } catch (error) {
    console.error('Kage could not keep itself for offline use', error);
  }
}
