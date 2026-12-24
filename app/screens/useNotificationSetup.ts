import { useCallback, useEffect, useRef, useState } from 'react';
import { notificationStatus, notifyPermission, openNotificationSettings, requestTest } from '../host/alerts.ts';

type Test = 'idle' | 'busy' | 'sent' | 'failed' | 'settingsFailed';

function feedback(status: string, native: boolean, test: Test, preview: boolean, who: string) {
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

export function useNotificationSetup(preview = false, who = 'Kage') {
  const native = notifyPermission() === 'native';
  const [status, setStatus] = useState('unknown');
  const [test, setTest] = useState<Test>('idle');
  const generation = useRef(0);
  const refresh = useCallback(async () => {
    if (preview) return;
    const id = ++generation.current;
    const next = await notificationStatus();
    if (id !== generation.current) return;
    setStatus(next);
    if (next !== 'granted') setTest(before => before === 'sent' ? 'idle' : before);
  }, [preview]);
  useEffect(() => {
    void refresh();
    window.addEventListener('focus', refresh);
    return () => { generation.current++; window.removeEventListener('focus', refresh); };
  }, [refresh]);
  async function send() {
    setTest('busy');
    const sent = preview || await requestTest(who);
    setTest(sent ? 'sent' : 'failed');
    await refresh();
  }
  async function settings() {
    setTest(await openNotificationSettings() ? 'idle' : 'settingsFailed');
  }
  const blocked = ['denied', 'quiet', 'unsupported', 'legacy'].includes(status);
  const showSettings = native && !preview && status !== 'legacy' && (blocked || test === 'failed' || test === 'sent');
  const label = test === 'sent' ? 'Send again' : status === 'default' ? 'Allow and test' : 'Send a test';
  return { test, send, settings, blocked, showSettings, label, hint: feedback(status, native, test, preview, who), native };
}
