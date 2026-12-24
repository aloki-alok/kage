import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchSettings, forgetFact, readSettings, saveSetting, type SettingsPatch, type SettingsView } from '../hub-client/settings.ts';

const RETRY_MS = 2000;

export function useSettings() {
  const [view, setView] = useState<SettingsView>(() => readSettings(null));
  const [loaded, setLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [why, setWhy] = useState<string>();
  const [saving, setSaving] = useState(0);
  const [savedNote, setSavedNote] = useState<string>();
  const viewRef = useRef(view);
  useEffect(() => { viewRef.current = view; }, [view]);
  const chain = useRef(Promise.resolve());
  const load = useCallback(async () => {
    const got = await fetchSettings();
    if (got) { setView(got); setLoadFailed(false); }
    else setLoadFailed(true);
    setLoaded(true);
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!loadFailed) return;
    const again = setInterval(() => void load(), RETRY_MS);
    return () => clearInterval(again);
  }, [loadFailed, load]);

  const enqueue = useCallback((job: () => Promise<void>) => {
    const run = async () => { setSaving(n => n + 1); try { await job(); } finally { setSaving(n => Math.max(0, n - 1)); } };
    chain.current = chain.current.then(run, run);
    return chain.current;
  }, []);

  const change = useCallback(async (patch: SettingsPatch, apply: (v: SettingsView) => SettingsView) => {
    await enqueue(async () => {
      const before = viewRef.current;
      setView(apply(before));
      setWhy(undefined);
      setSavedNote(undefined);
      const got = await saveSetting(patch);
      if (!got.ok) { setView(before); setWhy(got.why); }
      else {
        const saved = (got.body as { saved?: { applies?: string }[] } | null)?.saved;
        setSavedNote(saved?.[0]?.applies === 'when Kage is quiet' ? 'Saved. Applies when Kage is quiet.' : 'Saved.');
        await load();
      }
    });
  }, [enqueue]);

  const forget = useCallback(async (key: string) => {
    await enqueue(async () => {
      const before = viewRef.current;
      setView(v => ({ ...v, facts: v.facts.filter(f => f.key !== key) }));
      setWhy(undefined);
      const got = await forgetFact(key);
      if (!got.ok) { setView(before); setWhy(got.why); }
    });
  }, [enqueue]);

  return { view, loaded, loadFailed, saving: saving > 0, savedNote, why, change, forget, retry: load };
}

export type SettingsState = ReturnType<typeof useSettings>;
