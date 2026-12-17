import { useCallback, useEffect, useState } from 'react';
import type { AppCard } from '../../src/core/app-contract.ts';
import { fetchCards, fetchNotes, type Note } from '../hub-client/chat.ts';
import { fetchPeople } from '../hub-client/details.ts';

const EVERY_MS = 2_000;

export type Inbox = { cards?: AppCard[]; notes?: Note[]; names: Record<string, string>; answered: (id: string) => void };

export function useInbox(on: boolean): Inbox {
  const [cards, setCards] = useState<AppCard[]>();
  const [notes, setNotes] = useState<Note[]>();
  const [names, setNames] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!on) return;
    const pull = () => void fetchPeople().then(next => setNames(before => (Object.keys(next).length === Object.keys(before).length ? before : next)));
    pull();
    const every = setInterval(pull, 30_000);
    return () => clearInterval(every);
  }, [on]);
  useEffect(() => {
    if (!on) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function pull() {
      const [c, n] = await Promise.all([fetchCards(), fetchNotes()]);
      if (stopped) return;
      if (c.kind === 'cards') setCards(c.cards);
      if (n.kind === 'notes') setNotes(before => (before && before.length === n.notes.length && before.at(-1)?.at === n.notes.at(-1)?.at ? before : n.notes));
      timer = setTimeout(() => void pull(), EVERY_MS);
    }
    void pull();
    return () => { stopped = true; clearTimeout(timer); };
  }, [on]);
  const answered = useCallback((id: string) => setCards(before => before?.filter(c => c.id !== id)), []);
  return { cards, notes, names, answered };
}
