import { useState, useSyncExternalStore } from 'react';
import { Button } from '../design/Button.tsx';
import { Activity, Quiet } from '../design/Quiet.tsx';
import type { ChatItem } from '../hub-client/chat.ts';
import type { Sidebar, SideRow } from '../hub-client/sidebar.ts';
import { readPref } from '../host/prefs.ts';
import { outbox } from './app-outbox.ts';
import { atRest, jobNow } from './chat-quiet.ts';
import { useStopping } from './useStopping.ts';

type Resting = { key: string; last: number; rest: boolean };
type Asked = { key: string; loaded: boolean; items: readonly ChatItem[]; busy: boolean };

export function useRest({ key, loaded, items, busy }: Asked) {
  const last = Math.max(0, ...items.map(i => ('at' in i ? i.at : 0)));
  const [held, hold] = useState<Resting>(), here = held?.key === key ? held : undefined;
  if (loaded && !here) hold({ key, last, rest: atRest({ loaded, last, seen: Number(readPref(`kage.seen.${key}`) ?? 0), now: Date.now(), busy }) });
  else if (here?.rest && (busy || last > here.last)) hold({ ...here, rest: false });
  return { resting: Boolean(here?.rest) && !busy, wake: () => hold({ key, last, rest: false }) };
}

export const ShowChat = ({ onChat }: { onChat: () => void }) => <Button tone="quiet" size="small" onClick={onChat}>Show the chat</Button>;

type HomeProps = { sidebar: Sidebar; onOpen: (row: SideRow) => void; onChat?: (() => void) | undefined };

export function HomeRest({ sidebar, onOpen, onChat }: HomeProps) {
  const job = jobNow(sidebar), key = job?.key ?? '';
  const { stop, stopping } = useStopping(key, Boolean(job));
  const { problem } = useSyncExternalStore(outbox.watch, () => outbox.of(key));
  return (
    <Quiet title="All caught up" foot={onChat && <ShowChat onChat={onChat} />}>
      {job && <Activity stopping={stopping} onOpen={() => onOpen(job)} onStop={stop}>{job.title}</Activity>}
      <span role="status">{job && problem}</span>
    </Quiet>
  );
}
