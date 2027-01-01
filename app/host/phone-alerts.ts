import { previewsOn, watchPrefs } from './prefs.ts';

export type AlertDoor = { key: () => Promise<string | undefined>; join: (address: object) => Promise<boolean> };

const plain = (key: ArrayBuffer | null | undefined) => btoa(String.fromCharCode(...new Uint8Array(key ?? new ArrayBuffer(0)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function signUp(door: AlertDoor): Promise<boolean> {
  if (!('PushManager' in window) || Notification.permission !== 'granted') return false;
  try {
    const key = await door.key();
    if (!key) return false;
    const { pushManager } = await navigator.serviceWorker.ready;
    const kept = await pushManager.getSubscription();
    const fits = kept !== null && plain(kept.options.applicationServerKey) === key;
    if (kept && !fits) await kept.unsubscribe();
    const address = fits ? kept : await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    for (;;) {
      const previews = previewsOn();
      const joined = await door.join({ ...address.toJSON(), previews });
      if (previews === previewsOn()) return joined;
    }
  } catch (error) {
    console.error('This phone could not sign up for alerts', error);
    return false;
  }
}

let signingUp: Promise<boolean> | undefined;

export function joinAlerts(door: AlertDoor): Promise<boolean> {
  return signingUp ??= signUp(door).finally(() => { signingUp = undefined; });
}

export function stayJoined(door: AlertDoor): () => void {
  const join = () => { if (!document.hidden) void joinAlerts(door); };
  let previews = previewsOn();
  const stop = watchPrefs(() => {
    const next = previewsOn();
    if (previews === next) return;
    previews = next;
    void joinAlerts(door);
  });
  join();
  document.addEventListener('visibilitychange', join);
  return () => { stop(); document.removeEventListener('visibilitychange', join); };
}
