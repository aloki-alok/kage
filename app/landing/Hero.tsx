import { useState } from 'react';
import { PaceSlider } from '../design/PaceSlider.tsx';
import { TalkBar } from '../design/TalkBar.tsx';
import { AppWindow } from './AppWindow.tsx';
import { GetKage } from './GetKage.tsx';
import { Loose } from './Loose.tsx';
import { PlayfulTitle } from './PlayfulTitle.tsx';
import { useTask } from './useTask.ts';
import { voiceLevel } from './voice.ts';
import styles from './landing.module.css';


const silent = () => 0;

export function Hero() {
  const task = useTask(), [since, setSince] = useState<number | undefined>(() => Date.now()), [muted, setMuted] = useState(false);
  const { phase, lines } = task.talk, [whole, setWhole] = useState(false), [pace, setPace] = useState(1);
  const callAgain = () => { setMuted(false); setSince(Date.now()); task.again(); };
  return (
    <section className={styles.hero} data-sky="morning">
      <div className={styles.opening}>
        <PlayfulTitle>Step away and Kage keeps working</PlayfulTitle>
        <p className={styles.lede}>Call it, message it or tag it in Slack. Your own Claude Code does the work on your computer while it is awake. It asks before commands your Claude Code settings don’t allow.</p>
        <GetKage />
      </div>
      <div className={styles.stage}>
        <AppWindow task={task} onCall={since ? undefined : callAgain} />
        {since && <Loose className={`${styles.loose} ${styles.looseCall}`} round={26}>
          <TalkBar phase={muted ? 'muted' : phase} name="Kage" mark="kage" muted={muted} since={since} live={since} lines={lines} level={muted || phase === 'listening' ? silent : voiceLevel} options={<PaceSlider label="Speaking speed" min={0.8} max={1.5} step={0.1} value={pace} onChange={setPace} />} onMute={setMuted} onEnd={() => setSince(undefined)} whole={whole} onWhole={setWhole} />
        </Loose>}
      </div>
    </section>
  );
}
