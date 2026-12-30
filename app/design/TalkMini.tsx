import { Icon } from './Icon.tsx';
import { Clock, type TalkPhase } from './TalkBar.tsx';
import { TalkWave } from './TalkWave.tsx';
import { talkLabel } from './talk-label.ts';
import { useName } from './named.ts';
import styles from './TalkMini.module.css';

const MINI_BARS = 7;

export function TalkMini({ phase, name, muted, since, leaving, level }: { phase: TalkPhase; name: string; muted: boolean; since?: number | undefined; leaving: boolean; level: () => number }) {
  const said = talkLabel(phase, since !== undefined, muted, useName());
  return (
    <button type="button" className={styles.mini} data-talk-bar data-grab data-resize data-phase={phase} data-leaving={leaving || undefined} inert={leaving} aria-label={`Open the call with ${name}. ${said}`} title="Open the call">
      {muted ? <Icon name="micOff" size={18} /> : <><TalkWave level={level} count={MINI_BARS} /><span className={styles.still}><Icon name="call" size={18} /></span></>}
      {since === undefined ? <span className={styles.waiting}>Connecting</span> : <Clock since={since} />}
    </button>
  );
}
