import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import type { PhoneVerb, PhoneView } from '../../src/core/app-contract.ts';
import { changePhones, lookAtPhones } from '../hub-client/phone-link.ts';
import { watchPhones } from '../hub-client/phone-watch.ts';

const EVERY_MS = 2000;
const watchers = new Set<() => void>();
let latest: PhoneView | undefined;

function remember(view: PhoneView) {
  latest = view;
  for (const tell of watchers) tell();
}

const watch = (tell: () => void) => {
  watchers.add(tell);
  return () => { watchers.delete(tell); };
};

export const useLatestPhones = () => useSyncExternalStore(watch, () => latest);

export const lookOnce = () => void lookAtPhones().then(got => { if (got.ok) remember(got.view); });

export function usePhoneView() {
  const view = useLatestPhones();
  const [why, setWhy] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [phones] = useState(() => watchPhones({ look: lookAtPhones, change: changePhones, onView: remember, onWhy: setWhy }));
  useEffect(() => {
    void phones.look();
    const again = setInterval(() => { if (document.visibilityState === 'visible') void phones.look(); }, EVERY_MS);
    return () => clearInterval(again);
  }, [phones]);
  const change = useCallback(async (verb: PhoneVerb, fields?: object) => {
    setBusy(true);
    return phones.change(verb, fields).finally(() => setBusy(false));
  }, [phones]);
  return { view, why, busy, change };
}
