type Invoke = (command: string, args: Record<string, unknown>) => Promise<unknown>;

const tauriInvoke = (): Invoke | undefined => (window as { __TAURI__?: { core?: { invoke?: Invoke } } }).__TAURI__?.core?.invoke;

async function send(title: string, body: string, key?: string): Promise<boolean> {
  try {
    const invoke = tauriInvoke();
    if (invoke) {
      await invoke('alert', { title, body, ...(key && { key }) });
      return true;
    }
    if (notifyPermission() !== 'granted') return false;
    const alert = new Notification(title, { body });
    alert.onclick = () => {
      window.focus();
      if (key) (window as { kageOpenChat?: (key: string) => void }).kageOpenChat?.(key);
    };
    return true;
  } catch (error) {
    console.error('Kage could not send a notification', error);
    return false;
  }
}

export function notify(title: string, body: string, key?: string, visibleKey?: string) {
  if (!document.hasFocus() || (key && visibleKey !== undefined && visibleKey !== key)) void send(title, body, key);
}

export function setBadge(count: number) {
  tauriInvoke()?.('badge', { count }).catch((e: unknown) => console.error('kage badge', e));
}

export function notifyPermission(): string {
  if (tauriInvoke()) return 'native';
  return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
}

export function testNotify() {
  return send('Kage test', 'Your test banner from Kage.');
}

export async function askToNotify(): Promise<boolean> {
  if (tauriInvoke()) return (await notificationStatus(true)) === 'granted';
  if (typeof Notification === 'undefined') return false;
  try { return await Notification.requestPermission() === 'granted'; }
  catch { return false; }
}

export async function requestTest() {
  return (notifyPermission() === 'granted' || await askToNotify()) && testNotify();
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

export async function notificationChat(opened?: string) {
  const invoke = tauriInvoke();
  if (!invoke) return;
  try {
    const key = await invoke('notification_chat', { opened });
    if (typeof key === 'string') return key;
  } catch (error) {
    console.debug('Kage could not check the notification destination', error);
  }
}
