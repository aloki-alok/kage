import type { AppAction } from '../../src/core/app-contract.ts';
import { heldBack } from './held-back.ts';
import { busyLabel, doneWords, requestOf, type Choice } from '../hub-client/answer-place.ts';
import type { ActResult } from '../hub-client/chat.ts';
import type { Wait } from '../hub-client/sidebar.ts';

const DONE_SHOWN = 2;

export type Tried = { busy?: string; problem?: string };
type Entry =
  | { state: 'sending'; busy: string }
  | { state: 'refused'; problem: string; unreached?: true | undefined }
  | { state: 'answered'; label: string; chat: string; listed: boolean; undo?: true };
type Entries = ReadonlyMap<string, Entry>;
type Shown = ReadonlyMap<string, { question: string; chat: string }>;
type Act = (action: AppAction, fields: Record<string, string | boolean>) => Promise<ActResult>;

const hides = (entry: Entry | undefined) => entry?.state === 'answered' && entry.listed;

const answeredIn = (entries: Entries, chat: string) =>
  [...entries].flatMap(([id, e]) => (e.state === 'answered' && e.chat === chat ? [{ id, label: e.label, listed: e.listed, ...(e.undo && { undo: e.undo }) }] : []));

function triedOf(entries: Entries): Record<string, Tried> {
  return Object.fromEntries([...entries].flatMap(([id, e]): [string, Tried][] => {
    if (e.state === 'sending') return [[id, { busy: e.busy }]];
    return e.state === 'refused' ? [[id, { problem: e.problem }]] : [];
  }));
}

function settled(entries: Entries, listed: ReadonlySet<string>): Entries {
  const next = new Map(entries), chats = new Set<string>();
  let changed = false;
  for (const [id, entry] of entries) {
    if (entry.state === 'answered') chats.add(entry.chat);
    if (listed.has(id)) continue;
    if (entry.state === 'refused') changed = next.delete(id) || changed;
    if (entry.state === 'answered' && entry.listed) {
      next.set(id, { ...entry, listed: false });
      changed = true;
    }
  }
  for (const chat of chats) {
    for (const old of answeredIn(next, chat).slice(0, -DONE_SHOWN)) if (!old.listed) changed = next.delete(old.id) || changed;
  }
  return changed ? next : entries;
}

function without(entries: Entries, id: string) {
  const next = new Map(entries);
  next.delete(id);
  return next;
}

function onceReached(entries: Entries): Entries {
  const next = new Map([...entries].filter(([, e]) => !(e.state === 'refused' && e.unreached)));
  return next.size === entries.size ? entries : next;
}

export function createAnswers({ act, later, dismissed }: { act: Act; later?: Parameters<typeof heldBack>[0]; dismissed?: (id: string) => void }) {
  let entries: Entries = new Map();
  const asked = new Map<string, { question: string; chat: string }>(), watchers = new Set<() => void>();

  function publish(next: Entries) {
    if (next === entries) return;
    entries = next;
    for (const heard of watchers) heard();
  }
  const put = (id: string, entry: Entry) => publish(without(entries, id).set(id, entry));

  const held = heldBack(later);

  const ask = async (w: Wait, choice: Choice) => {
    const { action, fields } = requestOf(w, choice);
    const reply = await act(action, fields);
    if (!reply.ok) put(w.id, { state: 'refused', problem: reply.why, unreached: reply.unreached });
    return reply;
  };

  function dismiss(w: Wait, choice: Choice, chat: string): ActResult {
    const gone = { state: 'answered', label: doneWords(w, choice, {}), chat, listed: true } as const;
    put(w.id, { ...gone, undo: true });
    held.hold(w.id, () => { put(w.id, gone); void ask(w, choice).then(reply => { if (reply.ok) dismissed?.(w.id); }); });
    return { ok: true };
  }

  async function send(w: Wait, choice: Choice, chat: string): Promise<ActResult | undefined> {
    if (entries.get(w.id)?.state === 'sending' || hides(entries.get(w.id))) return undefined;
    if (choice.by === 'dismiss') return dismiss(w, choice, chat);
    put(w.id, { state: 'sending', busy: busyLabel(choice) });
    const reply = await ask(w, choice);
    if (reply.ok) put(w.id, { state: 'answered', label: doneWords(w, choice, reply), chat, listed: true });
    return reply;
  }

  function settle(listed: ReadonlySet<string>, draftOf: (id: string) => string) {
    for (const id of asked.keys()) if (!listed.has(id) && entries.get(id)?.state !== 'sending' && !draftOf(id).trim()) asked.delete(id);
    publish(settled(entries, listed));
  }

  return {
    send,
    reached: () => publish(onceReached(entries)),
    undo: (id: string) => { if (held.drop(id)) publish(without(entries, id)); },
    flush: held.flush,
    holding: held.any,
    settle,
    watch: (heard: () => void) => { watchers.add(heard); return () => { watchers.delete(heard); }; },
    snapshot: () => entries,
    open: (waits: readonly Wait[]) => waits.filter(w => !hides(entries.get(w.id))),
    tried: () => triedOf(entries),
    done: (chat: string) => answeredIn(entries, chat).slice(-DONE_SHOWN).map(({ id, label, undo: can }) => ({ id, label, ...(can && { undo: can }) })),
    has: (id: string) => entries.has(id),
    see: (waits: readonly Wait[], chat: string) => { for (const w of waits) asked.set(w.id, { question: w.headline, chat }); },
    shown: (): Shown => asked,
  };
}
