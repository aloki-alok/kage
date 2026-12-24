import { useReducer, useEffect } from 'react';
import { UPLOAD_MOST_BYTES } from '../../src/core/app-contract.ts';
import { readPref, writePref } from '../host/prefs.ts';
import { act } from '../hub-client/chat.ts';
import { holdReloadWhile } from '../hub-client/live.ts';
import { onReached } from '../hub-client/reached.ts';
import { uploadFile } from '../hub-client/upload.ts';
import { createOutbox } from './outbox.ts';

export const outbox = createOutbox({ most: UPLOAD_MOST_BYTES, upload: uploadFile, act, load: key => readPref(`kage.draft.${key}`), save: (key, text) => writePref(`kage.draft.${key}`, text || undefined) });
holdReloadWhile(outbox.holdsFiles);
onReached(outbox.reached);

export function useUnsent() {
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => outbox.watch(redraw), []);
  return outbox.unsent;
}
