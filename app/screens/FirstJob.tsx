import { useEffect, useRef, useState } from 'react';
import { offersFirstJobs } from '../hub-client/first-run.ts';
import { fetchFacts, firstOffer, offerTaken, type FirstOffer } from '../hub-client/first-offer.ts';
import { readPref, writePref } from '../host/prefs.ts';
import { Cast } from '../design/Cast.tsx';
import styles from './FirstJob.module.css';

const OFFERED_PREF = 'kage.firstjobs.done';

type Chat = { offer: boolean; loaded: boolean; messages: number; earlier: boolean; sending: boolean };

export function useFirstOffer({ offer, ...chat }: Chat): { offer?: FirstOffer } | undefined {
  const used = offer && (chat.sending || (chat.loaded && (chat.messages > 0 || chat.earlier)));
  useEffect(() => { if (used) writePref(OFFERED_PREF, '1'); }, [used]);
  const shows = offer && offersFirstJobs({ ...chat, offeredBefore: Boolean(readPref(OFFERED_PREF)) });
  const [found, setFound] = useState<FirstOffer>();
  useEffect(() => {
    if (!shows) return;
    let gone = false;
    void fetchFacts().then(facts => { if (!gone) setFound(firstOffer(facts)); });
    return () => { gone = true; };
  }, [shows]);
  return shows ? { ...(found && { offer: found }) } : undefined;
}

export function useAccept(task: string | undefined, onSend: (task: string) => void) {
  const shownAt = useRef<number>(undefined);
  useEffect(() => { shownAt.current = task ? performance.now() : undefined; }, [task]);
  return task ? { text: task, onAccept: ({ held }: { held: boolean }) => { if (offerTaken({ shownAt: shownAt.current, now: performance.now(), held })) onSend(task); } } : undefined;
}

const sizeFor = (mark: string) => (mark.length > 14 ? 'word' : mark.length > 8 ? 'hello' : 'name');

export function FirstWords({ mark, offer }: { mark: string; offer: FirstOffer | undefined }) {
  return (
    <div className={styles.first}>
      <Cast text={mark} size={sizeFor(mark)} />
      <div className={styles.words} role="status">
        {offer && <div className={styles.arrive}><h2>{offer.line}</h2><p>{offer.note}</p></div>}
      </div>
    </div>
  );
}
