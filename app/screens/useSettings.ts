import { useCallback, useEffect, useRef, useState } from 'react';
import { saveQueue } from '../hub-client/save-queue.ts';
import { fetchSettings, forgetFact, readSettings, saveSetting, type SettingsPatch, type SettingsView } from '../hub-client/settings.ts';

const RETRY_MS = 2000;

export function useSettings() {
  const [view, setView] = useState<SettingsView>(() => readSettings(null));
  const [loaded, setLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [why, setWhy] = useState<string>();
  const [saving, setSaving] = useState(0);
  const [savedNote, setSavedNote] = useState<string>();
  const [queue] = useState(() => saveQueue(view, { show: setView, trouble: setWhy, saving: setSaving }));
  const shown = useRef(false);
  const load = useCallback(async () => {
    const got = await fetchSettings();
    if (got) { shown.current = true; queue.put(got); setLoadFailed(false); }
    else if (!shown.current) setLoadFailed(true);
    setLoaded(true);
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!loadFailed && !view.waiting.length) return;
    const again = setInterval(() => { if (!document.hidden) void load(); }, RETRY_MS);
    return () => clearInterval(again);
  }, [loadFailed, load, view.waiting.length]);

  const change = useCallback((patch: SettingsPatch, apply: (v: SettingsView) => SettingsView) => {
    setSavedNote(undefined);
    return queue.save(apply, () => saveSetting(patch), async got => {
      const saved = (got.ok && got.body as { saved?: { applies?: string }[] } | null || null)?.saved;
      setSavedNote(saved?.[0]?.applies === 'when Kage is quiet' ? 'Saved. Kage uses it once it finishes its current work.' : 'Saved.');
      await load();
    });
  }, [queue, load]);

  const forget = useCallback(async (key: string) => { await queue.save(v => ({ ...v, facts: v.facts.filter(f => f.key !== key) }), () => forgetFact(key)); }, [queue]);

  return { view, loaded, loadFailed, saving: saving > 0, savedNote, why, change, forget, retry: load };
}

export type SettingsState = ReturnType<typeof useSettings>;
