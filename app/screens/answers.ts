import type { AppAction } from '../../src/core/app-contract.ts';
import { busyLabel, doneWords, requestOf, type Choice } from '../hub-client/answer-place.ts';
import type { ActResult } from '../hub-client/chat.ts';
import type { Wait } from '../hub-client/sidebar.ts';

const DONE_SHOWN = 2;

export type Tried = { busy?: string; problem?: string };
type Entry =
  | { state: 'sending'; busy: string }
  | { state: 'refused'; problem: string }
  | { state: 'answered'; label: string; chat: string; listed: boolean };
type Entries = ReadonlyMap<string, Entry>;
type Shown = ReadonlyMap<string, { question: string; chat: string }>;
type Act = (action: AppAction, fields: Record<string, string | boolean>) => Promise<ActResult>;

const hides = (entry: Entry | undefined) => entry?.state === 'answered' && entry.listed;

const answeredIn = (entries: Entries, chat: string) =>
  [...entries].flatMap(([id, e]) => (e.state === 'answered' && e.chat === chat ? [{ id, label: e.label, listed: e.listed }] : []));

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

export function createAnswers({ act }: { act: Act }) {
  let entries: Entries = new Map();
  const asked = new Map<string, { question: string; chat: string }>(), watchers = new Set<() => void>();

  function publish(next: Entries) {
    if (next === entries) return;
    entries = next;
    for (const heard of watchers) heard();
  }
  function put(id: string, entry: Entry) {
    const next = new Map(entries);
    next.delete(id);
    publish(next.set(id, entry));
  }

  async function send(w: Wait, choice: Choice, chat: string): Promise<ActResult | undefined> {
    if (entries.get(w.id)?.state === 'sending' || hides(entries.get(w.id))) return undefined;
    put(w.id, { state: 'sending', busy: busyLabel(choice) });
    const { action, fields } = requestOf(w, choice);
    const reply = await act(action, fields);
    put(w.id, reply.ok ? { state: 'answered', label: doneWords(w, choice, reply), chat, listed: true } : { state: 'refused', problem: reply.why });
    return reply;
  }

  function settle(listed: ReadonlySet<string>, draftOf: (id: string) => string) {
    for (const id of asked.keys()) if (!listed.has(id) && entries.get(id)?.state !== 'sending' && !draftOf(id).trim()) asked.delete(id);
    publish(settled(entries, listed));
  }

  return {
    send,
    settle,
    watch: (heard: () => void) => { watchers.add(heard); return () => { watchers.delete(heard); }; },
    snapshot: () => entries,
    open: (waits: readonly Wait[]) => waits.filter(w => !hides(entries.get(w.id))),
    tried: () => triedOf(entries),
    done: (chat: string) => answeredIn(entries, chat).slice(-DONE_SHOWN).map(({ id, label }) => ({ id, label })),
    has: (id: string) => entries.has(id),
    see: (waits: readonly Wait[], chat: string) => { for (const w of waits) asked.set(w.id, { question: w.headline, chat }); },
    shown: (): Shown => asked,
  };
}
