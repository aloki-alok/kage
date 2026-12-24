import { useEffect } from 'react';
import { FIRST_JOBS, offersFirstJobs } from '../hub-client/first-run.ts';
import { readPref, writePref } from '../host/prefs.ts';
import styles from './App.module.css';

const OFFERED_PREF = 'kage.firstjobs.done';

type Chat = { offer: boolean; loaded: boolean; messages: number; earlier: boolean; sending: boolean };

export function useFirstJobs({ offer, ...chat }: Chat, name: string, onSend: (text: string) => void) {
  const used = offer && chat.loaded && (chat.messages > 0 || chat.earlier);
  useEffect(() => { if (used) writePref(OFFERED_PREF, '1'); }, [used]);
  if (!offer || !offersFirstJobs({ ...chat, offeredBefore: Boolean(readPref(OFFERED_PREF)) })) return undefined;
  return (
    <div className={styles.first}>
      <p>Hi, I’m {name}. Try one of these.</p>
      {FIRST_JOBS.map(job => <button key={job} type="button" onClick={() => onSend(job)}>{job}</button>)}
    </div>
  );
}
