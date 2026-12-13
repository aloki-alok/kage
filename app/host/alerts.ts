type Invoke = (command: string, args: Record<string, unknown>) => Promise<unknown>;

const tauriInvoke = (): Invoke | undefined => (window as { __TAURI__?: { core?: { invoke?: Invoke } } }).__TAURI__?.core?.invoke;

function call(command: string, args: Record<string, unknown>) {
  tauriInvoke()?.(command, args).catch((e: unknown) => console.error(`kage ${command}`, e));
}

export function notify(title: string, body: string, key?: string) {
  if (!document.hasFocus()) call('alert', { title, body, ...(key && { key }) });
}

export function setBadge(count: number) {
  call('badge', { count });
}

export function notifyPermission(): string {
  return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
}

export async function testNotify() {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  call('alert', { title: 'Kage test', body: 'Notifications work.' });
}

export async function askToNotify() {
  if (typeof Notification !== 'undefined') await Notification.requestPermission();
}
