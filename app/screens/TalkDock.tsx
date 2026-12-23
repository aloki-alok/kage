import { useEffect } from 'react';
import { TalkBar } from '../design/TalkBar.tsx';
import type { Talk } from './useTalk.ts';
import styles from './App.module.css';

type Dock = { name: string; chat?: string | undefined; mustEnd: boolean };

export function useTalkDock(talk: Talk, { name, chat, mustEnd }: Dock) {
  const { end } = talk;
  useEffect(() => { if (mustEnd) end(); }, [mustEnd, end]);
  if (!talk.view && !talk.why) return undefined;
  return (
    <>
      {talk.why && <div className={styles.statusbar} role="alert">{talk.why}</div>}
      {talk.view && <TalkBar {...talk.view} name={name.toLowerCase()} level={talk.level} onMute={talk.mute} onMic={talk.pick} onEnd={talk.end} sounds={talk.sounds} onSounds={talk.setSounds} fast={talk.speed === 'fast'} onFast={on => talk.setSpeed(on ? 'fast' : 'smart')} place={talk.key === chat ? undefined : talk.place} />}
    </>
  );
}
