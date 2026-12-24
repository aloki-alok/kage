import { isSlackThreadKey, type AppAction } from '../../src/core/app-contract.ts';
import { addFiles, emptyHeld, lockFiles, markSaved, markUpload, removeFile, type Held } from '../design/attachments.ts';
import type { ActResult } from '../hub-client/chat.ts';
import type { UploadRead } from '../hub-client/upload.ts';

export type Pending = { text: string; session?: string | undefined; askedAt: number; held?: true };
export type Outgoing = { draft: string; held: Held; problem?: string | undefined; pending?: Pending | undefined };
type Context = { asked: number; session: string | undefined };
export type Started = { key: string; held?: true };
type Ways = {
  most: number;
  upload: (key: string, file: File, onProgress: (done: number) => void) => Promise<UploadRead>;
  act: (action: AppAction, fields: Record<string, string | string[]>) => Promise<ActResult>;
  load: (key: string) => string | undefined;
  save: (key: string, text: string) => void;
};

function outgoingStore({ load, save }: Pick<Ways, 'load' | 'save'>) {
  const chats = new Map<string, Outgoing>(), watchers = new Set<() => void>();

  function of(key: string): Outgoing {
    const known = chats.get(key);
    if (known) return known;
    const fresh = { draft: load(key) ?? '', held: emptyHeld };
    chats.set(key, fresh);
    return fresh;
  }
  function change(key: string, next: Partial<Outgoing>) {
    chats.set(key, { ...of(key), ...next });
    for (const heard of watchers) heard();
  }
  function write(key: string, draft: string) {
    save(key, draft);
    change(key, { draft });
  }
  const hold = (key: string, next: (held: Held) => Held) => change(key, { held: next(of(key).held) });
  const watch = (heard: () => void) => { watchers.add(heard); return () => { watchers.delete(heard); }; };
  const holdsFiles = () => [...chats.values()].some(chat => chat.held.files.length > 0);
  return { of, change, write, hold, watch, holdsFiles };
}

export function createOutbox({ most, upload, act, ...disk }: Ways) {
  const { of, change, write, hold, watch, holdsFiles } = outgoingStore(disk);

  async function uploadAll(key: string): Promise<string[] | undefined> {
    for (const [index, file] of of(key).held.files.entries()) {
      if (of(key).held.saved[index]) continue;
      hold(key, held => markUpload(held, index, 0));
      const up = await upload(key, file, done => hold(key, held => markUpload(held, index, done)));
      if ('why' in up) {
        hold(key, held => lockFiles(markUpload(held, index, 'failed'), false));
        change(key, { problem: `Could not attach ${file.name}. ${up.why}` });
        return undefined;
      }
      hold(key, held => markSaved(held, index, up.ref));
    }
    return of(key).held.saved.filter(ref => ref !== undefined);
  }

  async function send(key: string, { asked, session }: Context): Promise<Started | undefined> {
    const { draft: raw, held } = of(key), text = raw.trim();
    if (held.sending || (!text && !held.files.length)) return undefined;
    change(key, { held: lockFiles(held, true), problem: undefined });
    const refs = await uploadAll(key);
    if (!refs) return undefined;
    const r = await act(isSlackThreadKey(key) ? 'discuss' : 'tell', { key, text, ...(refs.length && { refs }) });
    if (!r.ok) {
      hold(key, now => lockFiles(now, false));
      change(key, { problem: r.why });
      return undefined;
    }
    if (of(key).draft === raw) write(key, '');
    const started = r.key && r.key !== key ? { key: r.key, ...(r.held && { held: r.held }) } : undefined;
    change(key, { held: emptyHeld, ...(!started && text && { pending: { text, session, askedAt: asked, ...(r.held && { held: r.held }) } }) });
    return started;
  }

  return {
    of, write, send, watch, holdsFiles,
    addFiles: (key: string, files: File[]) => hold(key, held => addFiles(held, files, most)),
    removeFile: (key: string, index: number) => hold(key, held => removeFile(held, index)),
    setProblem: (key: string, problem: string | undefined) => change(key, { problem }),
  };
}
