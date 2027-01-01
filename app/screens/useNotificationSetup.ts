import { useCallback, useEffect, useRef, useState } from 'react';
import { notificationStatus, notifyPermission, openNotificationSettings, requestTest } from '../host/alerts.ts';
import { joinAlerts } from '../host/phone-alerts.ts';
import { alertDoor } from '../hub-client/alert-door.ts';
import { notifyWords } from './notify-words.ts';

type Test = 'idle' | 'busy' | 'sent' | 'failed' | 'settingsFailed';

export function useNotificationSetup(preview = false, who = 'Kage', phone = false, on = true) {
  const native = notifyPermission() === 'native';
  const [status, setStatus] = useState('unknown');
  const [test, setTest] = useState<Test>('idle');
  const [closed, setClosed] = useState(false);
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
  useEffect(() => { if (phone && status === 'granted') void joinAlerts(alertDoor).then(setClosed); }, [phone, status]);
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
  return { test, send, settings, blocked, showSettings, label, hint: notifyWords({ status, native, test, preview, phone, who, closed, on }), native };
}
