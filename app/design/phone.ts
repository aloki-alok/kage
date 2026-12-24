import { useSyncExternalStore } from 'react';

export const PHONE_QUERY = '(max-width: 719px), (pointer: coarse) and (max-height: 500px)';

function watch(changed: () => void) {
  const query = matchMedia(PHONE_QUERY);
  query.addEventListener('change', changed);
  return () => query.removeEventListener('change', changed);
}

export const usePhone = () => useSyncExternalStore(watch, () => matchMedia(PHONE_QUERY).matches);
export const onTouch = () => matchMedia('(pointer: coarse)').matches;
