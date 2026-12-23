type Press = { key: string; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean };

export function onMac(where: { platform: string; userAgent: string }): boolean {
  return /mac/i.test(where.platform) || /Macintosh|Mac OS X/.test(where.userAgent);
}

export function commandKey(event: Press, key: string, mac: boolean): boolean {
  const held = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  return held && event.key.toLowerCase() === key && !event.shiftKey;
}

export function shortcutLabel(key: string, mac: boolean): string {
  return mac ? `⌘${key.toUpperCase()}` : `Ctrl+${key.toUpperCase()}`;
}

type Chord = Press & { altKey: boolean; code?: string };

export function sideKey(event: Chord, mac: boolean): boolean {
  const held = mac ? event.ctrlKey && event.metaKey && !event.altKey : event.ctrlKey && event.altKey && !event.metaKey;
  return held && !event.shiftKey && (event.key.toLowerCase() === 's' || event.code === 'KeyS');
}

export function sideKeyLabel(mac: boolean): string {
  return mac ? '⌃⌘S' : 'Ctrl+Alt+S';
}

export function talkKey(event: Chord, mac: boolean): 'mute' | 'hangup' | undefined {
  const held = event.shiftKey && !event.altKey && (mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey);
  return held ? ({ m: 'mute', e: 'hangup' } as const)[event.key.toLowerCase()] : undefined;
}

export function talkKeyLabel(what: 'mute' | 'hangup', mac: boolean): string {
  return `${mac ? '⇧⌘' : 'Ctrl+Shift+'}${what === 'mute' ? 'M' : 'E'}`;
}
