import { useEffect, useState } from 'react';
import { SEARCH_LEAST } from '../../src/core/app-contract.ts';
import { foundFor, searchMessages, type Found } from '../hub-client/search.ts';

const PAUSE = 250;

export function useMessageSearch(open: boolean) {
  const [query, setQuery] = useState('');
  const [answer, setAnswer] = useState<{ of: string; found: Found }>();
  const [again, setAgain] = useState(0);
  const asked = open && query.trim().length >= SEARCH_LEAST ? query.trim().slice(0, 200) : '';
  useEffect(() => { if (!open) setQuery(''); }, [open]);
  useEffect(() => {
    if (!asked) { setAnswer(undefined); return; }
    const stop = new AbortController();
    const timer = setTimeout(() => {
      void searchMessages(asked, stop.signal).then(found => setAnswer({ of: asked, found }), (e: unknown) => { if (!stop.signal.aborted) throw e; });
    }, PAUSE);
    return () => { clearTimeout(timer); stop.abort(); };
  }, [asked, again]);
  const current = answer?.of === asked;
  const retry = () => { setAnswer(undefined); setAgain(n => n + 1); };
  return { setQuery, asked, pending: Boolean(asked) && !current, found: foundFor(answer, asked), retry };
}
