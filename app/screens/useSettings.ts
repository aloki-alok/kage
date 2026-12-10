import { useCallback, useEffect, useState } from 'react';
import { fetchSettings, forgetFact, readSettings, saveSetting, type SettingsPatch, type SettingsView } from '../hub-client/settings.ts';

export function useSettings() {
  const [view, setView] = useState<SettingsView>(() => readSettings(null));
  const [why, setWhy] = useState<string>();
  useEffect(() => {
    let stopped = false;
    void fetchSettings().then(got => { if (!stopped && got) setView(got); });
    return () => { stopped = true; };
  }, []);

  const change = useCallback(async (patch: SettingsPatch, apply: (v: SettingsView) => SettingsView) => {
    const before = view;
    setView(apply);
    setWhy(undefined);
    const got = await saveSetting(patch);
    if (!got.ok) { setView(before); setWhy(got.why); }
  }, [view]);

  const forget = useCallback(async (id: string) => {
    const before = view;
    setView(v => ({ ...v, facts: v.facts.filter(f => f.id !== id) }));
    setWhy(undefined);
    const got = await forgetFact(id);
    if (!got.ok) { setView(before); setWhy(got.why); }
  }, [view]);

  return { view, why, change, forget };
}
