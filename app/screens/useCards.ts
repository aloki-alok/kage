import { useCallback, useEffect, useState } from 'react';
import type { AppCard } from '../../src/core/app-contract.ts';
import { fetchCards } from '../hub-client/chat.ts';

const EVERY_MS = 2_000;

export function useCards(on: boolean): { cards: AppCard[]; answered: (id: string) => void } {
  const [cards, setCards] = useState<AppCard[]>([]);
  useEffect(() => {
    if (!on) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function pull() {
      const read = await fetchCards();
      if (stopped) return;
      if (read.kind === 'cards') setCards(read.cards);
      timer = setTimeout(() => void pull(), EVERY_MS);
    }
    void pull();
    return () => { stopped = true; clearTimeout(timer); };
  }, [on]);
  const answered = useCallback((id: string) => setCards(before => before.filter(c => c.id !== id)), []);
  return { cards, answered };
}
