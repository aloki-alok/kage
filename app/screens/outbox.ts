import { isSlackThreadKey, type AppAction } from '../../src/core/app-contract.ts';
import { addFiles, emptyHeld, lockFiles, markSaved, markUpload, removeFile, sentFiles, type Held } from '../design/attachments.ts';
import type { ActResult } from '../hub-client/chat.ts';
import type { UploadRead } from '../hub-client/upload.ts';

export type Pending = { text: string; session?: string | undefined; askedAt: number; next?: number | undefined; behind?: number; held?: true; sending?: true };
type Lost = { id: string; at: number; words: string };
export type Outgoing = { draft: string; held: Held; problem?: string | undefined; unreached?: true | undefined; failed?: true | undefined; pending?: Pending | undefined; earlier?: readonly Pending[] | undefined; lost?: Lost | undefined };
export type Ask = { at: number; text: string };
type Context = { asked: number; session: string | undefined; asks?: readonly Ask[]; next?: number | undefined };
type Loaded = { session: string | undefined; asks: readonly Ask[]; sure?: true };
export type Seen = { session: string | undefined; asked: number };
export type Started = { key: string; held?: true };
type Ways = {
  most: number;
  upload: (key: string, file: File, onProgress: (done: number) => void) => Promise<UploadRead>;
  act: (action: AppAction, fields: Record<string, string | string[]>) => Promise<ActResult>;
  load: (key: string) => string | undefined;
  save: (key: string, text: string) => void;
};

export function stillPending(sent: Pending | undefined, { session, asked }: Seen): Pending | undefined {
  if (!sent || asked > sent.askedAt) return undefined;
  return !sent.session || sent.session === session ? sent : undefined;
}

export const placeIn = (entries: readonly { at: number }[], asks: readonly Ask[]) => Math.max(0, ...(asks.length ? asks : entries).map(e => e.at));

export function stillWaiting({ pending, earlier = [] }: Pick<Outgoing, 'pending' | 'earlier'>, { session, asks, sure }: Loaded): Pending[] {
  const unread = asks.map(({ at, text }) => ({ at, lines: `\n${text}\n` }));
  return [...earlier, pending].flatMap(sent => {
    const here = stillPending(sent, { session, asked: 0 });
    if (!here) return [];
    const since = unread.filter(ask => ask.at > here.askedAt), line = `\n${here.text}\n`;
    const shown = since.find(ask => ask.lines.includes(line));
    if (shown) shown.lines = shown.lines.replace(line, () => '\n');
    const likelyRead = !sure && !here.held && since.length > (here.behind ?? 0);
    return shown || likelyRead ? [] : [here];
  });
}

export function sentBefore({ pending, earlier = [] }: Pick<Outgoing, 'pending' | 'earlier'>, { session, from }: { session: string; from: number }): number | undefined {
  const oldest = [...earlier, pending].find(sent => sent?.session === session && sent.next !== undefined);
  return oldest?.next !== undefined && oldest.next < from ? oldest.next : undefined;
}

const lostIn = (key: string) => `${key} lost`;
const SAME_MESSAGE_MS = 10 * 60_000;
function readLost(saved: string | undefined): Lost | undefined {
  const [id, at, words] = saved?.split('\n') ?? [];
  return id && words ? { id, at: Number(at), words } : undefined;
}

function outgoingStore({ load, save }: Pick<Ways, 'load' | 'save'>) {
  const chats = new Map<string, Outgoing>(), watchers = new Set<() => void>();

  function of(key: string): Outgoing {
    const known = chats.get(key);
    if (known) return known;
    const fresh = { draft: load(key) ?? '', held: emptyHeld, lost: readLost(load(lostIn(key))) };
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
  function setLost(key: string, lost: Lost | undefined) {
    save(lostIn(key), lost ? `${lost.id}\n${lost.at}\n${lost.words}` : '');
    change(key, { lost });
  }
  const hold = (key: string, next: (held: Held) => Held) => change(key, { held: next(of(key).held) });
  const watch = (heard: () => void) => { watchers.add(heard); return () => { watchers.delete(heard); }; };
  function reached() {
    for (const [key, chat] of chats) if (chat.unreached) change(key, { problem: undefined, unreached: undefined });
  }
  function forgetRead(key: string, loaded: Loaded) {
    const { pending, earlier } = of(key);
    if (pending && !pending.sending && !stillWaiting({ pending, earlier }, { ...loaded, sure: true }).length) change(key, waitingOnly([]));
  }
  const holdsFiles = () => [...chats.values()].some(chat => chat.held.files.length > 0 || Boolean(chat.held.later?.length));
  function unsent(key: string) {
    const chat = chats.get(key);
    return chat?.failed === true && (chat.draft.trim() !== '' || chat.held.files.length > 0);
  }
  const unsentKeys = () => [...chats.keys()].filter(unsent).sort().join('\n');
  return { of, change, write, setLost, hold, watch, forgetRead, holdsFiles, reached, unsent, unsentKeys };
}

const waitingOnly = (waiting: readonly Pending[]) => ({ pending: waiting.at(-1), earlier: waiting.slice(0, -1) });
const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

export function createOutbox({ most, upload, act, ...disk }: Ways) {
  const { of, change, write, setLost, hold, watch, forgetRead, holdsFiles, reached, unsent, unsentKeys } = outgoingStore(disk);

  async function uploadAll(key: string): Promise<string[] | undefined> {
    for (const [index, file] of of(key).held.files.entries()) {
      if (of(key).held.saved[index]) continue;
      hold(key, held => markUpload(held, index, 0));
      const up = await upload(key, file, done => hold(key, held => markUpload(held, index, done)));
      if ('why' in up) {
        hold(key, held => lockFiles(markUpload(held, index, 'failed'), false));
        change(key, { problem: `Could not attach ${file.name}. ${up.why}`, failed: true });
        return undefined;
      }
      hold(key, held => markSaved(held, index, up.ref));
    }
    return of(key).held.saved.filter(ref => ref !== undefined);
  }

  function giveBack(key: string, words: string) {
    const typed = of(key).draft;
    write(key, typed && typed !== words ? `${words}\n${typed}` : words);
  }

  async function send(key: string, { asked, session, asks = [], next }: Context, readyMade?: string): Promise<Started | undefined> {
    const { draft: raw, held } = of(key), kept = stillWaiting(of(key), { session, asks }), own = readyMade === undefined, text = (readyMade ?? raw).trim();
    const askedAt = Math.max(asked, ...kept.map(sent => sent.askedAt)), before = kept.map((sent, behind) => ({ ...sent, askedAt, behind }));
    const files = own ? held.files.length : 0;
    if (held.sending || (!text && !files)) return undefined;
    const place = { session, askedAt, ...(next !== undefined && { next }), ...(before.length && { behind: before.length }) };
    const words = files ? undefined : { text, ...place };
    change(key, { held: lockFiles(held, true), problem: undefined, unreached: undefined, failed: undefined, ...(words && { pending: { ...words, sending: true }, earlier: before, ...(own && { draft: '' }) }) });
    const refs = own ? await uploadAll(key) : [];
    if (!refs) return undefined;
    const sending = JSON.stringify([text, refs]), last = of(key).lost, now = Date.now();
    const same = last?.words === sending && now - last.at < SAME_MESSAGE_MS ? last : { id: newId(), at: now, words: sending };
    const r = await act(isSlackThreadKey(key) ? 'discuss' : 'tell', { key, text, sendId: same.id, ...(refs.length && { refs }) });
    setLost(key, !r.ok && r.unreached ? same : undefined);
    if (!r.ok) {
      hold(key, now => lockFiles(now, false));
      change(key, { problem: r.why, unreached: r.unreached, failed: true, ...(words && waitingOnly(before)) });
      if (words) giveBack(key, readyMade ?? raw);
      return undefined;
    }
    if (own && of(key).draft === (words ? '' : raw)) write(key, '');
    const started = r.key && r.key !== key ? { key: r.key, ...(r.held && { held: r.held }) } : undefined;
    const taken = !started && text ? { text, ...place, ...(r.held && { held: r.held }) } : undefined;
    change(key, { held: own ? sentFiles(of(key).held) : lockFiles(of(key).held, false), ...(taken || started ? { pending: taken, earlier: taken && before } : waitingOnly(before)) });
    return started;
  }

  return {
    of, send, watch, forgetRead,
    write: (key: string, draft: string) => { if (!draft.trim()) setLost(key, undefined); write(key, draft); }, holdsFiles, reached, unsent, unsentKeys,
    addFiles: (key: string, files: File[]) => hold(key, held => addFiles(held, files, most)),
    removeFile: (key: string, index: number) => { if (of(key).held.uploads[index] === 'failed') change(key, { problem: undefined, failed: undefined }); hold(key, held => removeFile(held, index)); },
    setProblem: (key: string, problem: string | undefined) => change(key, { problem }),
  };
}
