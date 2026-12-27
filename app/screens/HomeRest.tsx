import { useState, type ReactNode } from 'react';
import { Button } from '../design/Button.tsx';
import { Activity, Quiet } from '../design/Quiet.tsx';
import { act } from '../hub-client/chat.ts';
import type { Sidebar, SideRow } from '../hub-client/sidebar.ts';
import { readPref } from '../host/prefs.ts';
import { atRest, jobNow } from './chat-quiet.ts';

type Resting = { key: string; last: number; rest: boolean };
type Asked = { key: string; loaded: boolean; last: number; busy: boolean };

export function useRest({ key, loaded, last, busy }: Asked) {
  const [held, hold] = useState<Resting>(), here = held?.key === key ? held : undefined;
  if (loaded && !here) hold({ key, last, rest: atRest({ loaded, last, seen: Number(readPref(`kage.seen.${key}`) ?? 0), now: Date.now(), busy }) });
  else if (here?.rest && (busy || last > here.last)) hold({ ...here, rest: false });
  return { resting: Boolean(here?.rest) && !busy, wake: () => hold({ key, last, rest: false }) };
}

type HomeProps = { sidebar: Sidebar; composer?: ReactNode; onOpen: (row: SideRow) => void; onChat?: (() => void) | undefined };

export function HomeRest({ sidebar, composer, onOpen, onChat }: HomeProps) {
  const job = jobNow(sidebar), [why, setWhy] = useState<string>();
  const stop = (row: SideRow) => void act('end', { key: row.key, cut: true }).then(r => setWhy(r.ok ? undefined : r.why));
  return (
    <Quiet title="All caught up" composer={composer} foot={onChat && <Button tone="quiet" size="small" onClick={onChat}>Show the chat</Button>}>
      {why ?? (job && <Activity onOpen={() => onOpen(job)} onStop={() => stop(job)}>{job.title}</Activity>)}
    </Quiet>
  );
}
