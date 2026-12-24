import { useEffect, useState } from 'react';
import { offersFirstJobs } from '../hub-client/first-run.ts';
import { fetchFacts, firstOffer, type FirstOffer } from '../hub-client/first-offer.ts';
import { readPref, writePref } from '../host/prefs.ts';
import { Cast } from '../design/Cast.tsx';
import styles from './FirstJob.module.css';

const OFFERED_PREF = 'kage.firstjobs.done';

type Chat = { offer: boolean; loaded: boolean; messages: number; earlier: boolean; sending: boolean };

export function useFirstOffer({ offer, ...chat }: Chat): { offer?: FirstOffer } | undefined {
  const used = offer && chat.loaded && (chat.messages > 0 || chat.earlier);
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

export function FirstWords({ mark, offer }: { mark: string; offer: FirstOffer | undefined }) {
  return (
    <div className={styles.first}>
      <Cast text={mark} size={mark.length > 10 ? 'hello' : 'name'} />
      <div className={styles.words} role="status">
        {offer && <div className={styles.arrive}><h2>{offer.line}</h2><p>{offer.note}</p></div>}
      </div>
    </div>
  );
}
