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
