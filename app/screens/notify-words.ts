type Notified = { status: string; native: boolean; test: 'idle' | 'busy' | 'sent' | 'failed' | 'settingsFailed'; preview: boolean; phone: boolean; who: string; closed?: boolean; on?: boolean };

const ON_PHONE: Record<string, string> = {
  denied: 'Allow notifications for Kage in your phone’s settings.',
  quiet: 'Allow notifications for Kage in your phone’s settings.',
  unsupported: 'This phone cannot show notifications here.',
};

const reaches = (who: string, closed: boolean) => closed ? `Notifications arrive with ${who} closed too, while your computer is awake.` : `Notifications arrive only while ${who} is open on this phone.`;

function onPhone(status: string, test: Notified['test'], who: string, closed: boolean) {
  if (status === 'denied' || status === 'quiet' || status === 'unsupported') return ON_PHONE[status];
  if (test === 'failed') return undefined;
  if (test === 'sent') return `Look for a test notification from ${who}. If it’s missing, check Focus and notification settings. ${reaches(who, closed)}`;
  if (status === 'granted') return `${reaches(who, closed)} Send a test to check that one arrives.`;
  return status === 'default' ? `Allow notifications when asked. ${who} will send one test notification.` : ON_PHONE[status];
}

export function notifyWords({ status, native, test, preview, phone, who, closed = false, on = true }: Notified): string {
  const said = phone && !native && !preview ? onPhone(status, test, who, closed && on) : undefined;
  if (said) return said;
  if (preview) return 'Preview only. No notification will be sent.';
  if (test === 'settingsFailed') return 'Open System Settings → Notifications → Kage.';
  if (status === 'legacy') return 'Install the updated Kage Mac app to check permissions.';
  if (status === 'denied') return native ? 'Turn on Allow Notifications for Kage, then come back here.' : 'Allow notifications for this site in your browser.';
  if (status === 'quiet') return 'Banners are off. Choose a banner or alert style for Kage in System Settings.';
  if (status === 'unsupported') return 'This browser does not support notifications.';
  if (test === 'failed') return 'Could not send a test. Check notification permissions and try again.';
  if (test === 'sent') return `Look for a test banner from ${who}. If it’s missing, check Focus and notification settings.`;
  if (status === 'default') return `Allow notifications when asked. ${who} will send one test banner.`;
  if (status === 'granted') return 'Notifications are allowed. Send a test to check that a banner appears.';
  return 'Send a test to check your notification settings.';
}
