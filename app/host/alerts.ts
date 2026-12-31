type Invoke = (command: string, args: Record<string, unknown>) => Promise<unknown>;

const tauriInvoke = (): Invoke | undefined => (window as { __TAURI__?: { core?: { invoke?: Invoke } } }).__TAURI__?.core?.invoke;

export type Banner = { title: string; body: string; sound: boolean; buttons: { id: string; label: string }[]; threadId: string; open?: string };

const testBanner = (name: string): Banner => ({ title: `Test from ${name}`, body: `${name} tells you like this when it needs you.`, sound: false, buttons: [], threadId: 'kage' });

async function viaWorker({ title, body, threadId, sound, open }: Banner): Promise<boolean> {
  const page = await navigator.serviceWorker.getRegistration();
  if (!page?.active) return false;
  await page.showNotification(title, { body, tag: threadId, silent: !sound, data: { open } });
  return true;
}

async function send(banner: Banner): Promise<boolean> {
  try {
    const invoke = tauriInvoke();
    if (invoke) {
      await invoke('alert', { plan: banner });
      return true;
    }
    if (notifyPermission() !== 'granted') return false;
    if ('serviceWorker' in navigator && await viaWorker(banner)) return true;
    const alert = new Notification(banner.title, { body: banner.body, tag: banner.threadId, silent: !banner.sound });
    alert.onclick = () => {
      window.focus();
      if (banner.open) (window as { kageOpenChat?: (key: string) => void }).kageOpenChat?.(banner.open);
    };
    return true;
  } catch (error) {
    console.error('Kage could not send a notification', error);
    return false;
  }
}

export function notify(banner: Banner, visibleKey?: string) {
  const key = banner.open;
  if (!document.hasFocus() || (key && visibleKey !== undefined && visibleKey !== key)) void send(banner);
}

export function setBadge(count: number) {
  tauriInvoke()?.('badge', { count }).catch((e: unknown) => console.error('kage badge', e));
}

export function notifyPermission(): string {
  if (tauriInvoke()) return 'native';
  return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
}

export function testNotify(name = 'Kage') {
  return send(testBanner(name));
}

export async function askToNotify(): Promise<boolean> {
  if (tauriInvoke()) return (await notificationStatus(true)) === 'granted';
  if (typeof Notification === 'undefined') return false;
  try { return await Notification.requestPermission() === 'granted'; }
  catch { return false; }
}

export async function requestTest(name?: string) {
  return (notifyPermission() === 'granted' || await askToNotify()) && testNotify(name);
}

export async function notificationStatus(request = false): Promise<string> {
  const invoke = tauriInvoke();
  if (!invoke) return notifyPermission();
  try {
    const value = await invoke('notification_status', { request });
    return typeof value === 'string' ? value : 'unknown';
  } catch (error) {
    return String(error).match(/not found|not allowed|denied by acl/i) ? 'legacy' : 'unknown';
  }
}

export async function openNotificationSettings() {
  const invoke = tauriInvoke();
  if (!invoke) return false;
  try {
    await invoke('notification_settings', {});
    return true;
  } catch (error) {
    console.error('Could not open notification settings', error);
    return false;
  }
}

const TAPPED = 'kage.tapped';

function tappedInBrowser(opened?: string) {
  const url = new URL(location.href), arrived = url.searchParams.get('tapped');
  if (arrived) {
    sessionStorage.setItem(TAPPED, arrived);
    url.searchParams.delete('tapped');
    history.replaceState(history.state, '', `${url.pathname}${url.search}`);
  }
  if (opened !== undefined && opened === sessionStorage.getItem(TAPPED)) sessionStorage.removeItem(TAPPED);
  return sessionStorage.getItem(TAPPED) ?? undefined;
}

export async function notificationChat(opened?: string) {
  const invoke = tauriInvoke();
  try {
    if (!invoke) return tappedInBrowser(opened);
    const key = await invoke('notification_chat', { opened });
    if (typeof key === 'string') return key;
  } catch (error) {
    console.debug('Kage could not check the notification destination', error);
  }
}
