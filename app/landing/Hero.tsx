import { useState } from 'react';
import { TalkBar } from '../design/TalkBar.tsx';
import { AppWindow } from './AppWindow.tsx';
import { GetKage } from './GetKage.tsx';
import { Loose } from './Loose.tsx';
import { PlayfulTitle } from './PlayfulTitle.tsx';
import { useTask } from './useTask.ts';
import { voiceLevel } from './voice.ts';
import styles from './landing.module.css';

const none = () => undefined;

const silent = () => 0;

export function Hero() {
  const task = useTask(), [since, setSince] = useState<number | undefined>(() => Date.now()), [muted, setMuted] = useState(false);
  const { phase, words } = task.talk;
  const callAgain = () => { setMuted(false); setSince(Date.now()); task.again(); };
  return (
    <section className={styles.hero} data-sky="morning">
      <div className={styles.opening}>
        <PlayfulTitle>Step away and Kage keeps working</PlayfulTitle>
        <p className={styles.lede}>Call it, message it or tag it in Slack. Your own Claude Code does the work on your computer, and asks before anything it can’t undo.</p>
        <GetKage />
      </div>
      <div className={styles.stage}>
        <AppWindow task={task} onCall={since ? undefined : callAgain} />
        {since && <Loose className={`${styles.loose} ${styles.looseCall}`} round={26}>
          <TalkBar phase={muted ? 'muted' : phase} name="Kage" mark="kage" muted={muted} since={since} live={since} lines={words ? [words] : []} level={muted || phase === 'listening' ? silent : voiceLevel} options={null} onMute={setMuted} onEnd={() => setSince(undefined)} whole={false} onWhole={none} />
        </Loose>}
      </div>
    </section>
  );
}
