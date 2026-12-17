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

export function notify(title: string, body: string, key?: string) {
  if (!document.hasFocus()) void send(title, body, key);
}

export function setBadge(count: number) {
  tauriInvoke()?.('badge', { count }).catch((e: unknown) => console.error('kage badge', e));
}

export function notifyPermission(): string {
  if (tauriInvoke()) return 'native';
  return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
}

export function testNotify() {
  return send('Kage test', 'Notifications work.');
}

export async function askToNotify(): Promise<boolean> {
  if (tauriInvoke()) return testNotify();
  if (typeof Notification === 'undefined') return false;
  try { return await Notification.requestPermission() === 'granted'; }
  catch { return false; }
}

export async function requestTest() {
  if (notifyPermission() === 'native') return testNotify();
  return (notifyPermission() === 'granted' || await askToNotify()) && testNotify();
}
