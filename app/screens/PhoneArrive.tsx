import { KageAvatar } from '../design/Avatar.tsx';
import { Button } from '../design/Button.tsx';
import type { PhoneAction, PhoneScreen } from '../hub-client/phone-arrive.ts';
import { Hint, Stage, Tick } from './PhoneStage.tsx';
import styles from './PhoneSetup.module.css';

type Props = { screen: PhoneScreen; busy?: boolean; onAct: (action: PhoneAction) => void };

const spaced = (number: string) => `${number.slice(0, 3)} ${number.slice(3)}`;

export function PhoneArrive({ screen, busy = false, onAct }: Props) {
  return (
    <main className={styles.phone}>
      <Stage id={screen.id}>
        <div className={styles.page}>
          <div className={styles.middle}>
            {screen.id === 'all-set' ? <Tick /> : <KageAvatar size={56} />}
            <h1 className={styles.title} data-first-focus tabIndex={-1}>{screen.title}</h1>
            <p className={styles.lead}>{screen.lead}</p>
            {screen.number && <output className={styles.big} aria-label={`Your number is ${screen.number.split('').join(' ')}`}>{spaced(screen.number)}</output>}
            {screen.steps && <ol className={styles.steps}>{screen.steps.map(step => <li key={step}>{step}</li>)}</ol>}
            <Hint id={screen.id} hint={screen.hint} />
          </div>
          <div className={styles.foot}>
            {screen.main && <Button tone={screen.waiting ? 'quiet' : 'primary'} size="large" busy={busy} onClick={() => screen.main && onAct(screen.main.do)}>{screen.main.label}</Button>}
            {screen.other && <Button tone="quiet" size="large" onClick={() => screen.other && onAct(screen.other.do)}>{screen.other.label}</Button>}
          </div>
        </div>
      </Stage>
    </main>
  );
}
