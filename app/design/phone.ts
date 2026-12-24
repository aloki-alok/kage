import { useSyncExternalStore } from 'react';
import { PHONE_QUERY } from './phone-query.ts';

let always = false;
export const alwaysPhone = () => { always = true; };

function watch(changed: () => void) {
  const query = matchMedia(PHONE_QUERY);
  query.addEventListener('change', changed);
  return () => query.removeEventListener('change', changed);
}

export const usePhone = () => useSyncExternalStore(watch, () => always || matchMedia(PHONE_QUERY).matches, () => false);
export const onTouch = () => matchMedia('(pointer: coarse)').matches;
