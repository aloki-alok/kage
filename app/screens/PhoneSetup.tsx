import { useState, type FormEvent } from 'react';
import { Button } from '../design/Button.tsx';
import { Icon } from '../design/Icon.tsx';
import { QrCode } from '../design/QrCode.tsx';
import { cleanNumber, type ComputerAction, type ComputerScreen, type Leave } from '../hub-client/phone-setup.ts';
import { Hint, Stage, Tick } from './PhoneStage.tsx';
import styles from './PhoneSetup.module.css';

type Props = { screen: ComputerScreen; inDialog?: boolean; busy?: boolean; onAct: (action: ComputerAction, number?: string) => void; onLeave: (leave: Leave) => void };

const LEAVE: Record<Leave, string> = { later: 'Not now', cancel: 'Cancel setup', off: 'Turn off phones' };

function Done({ lines }: { lines: string[] }) {
  if (!lines.length) return null;
  return <ul className={styles.done}>{lines.map(line => <li key={line}><Icon name="done" />{line}</li>)}</ul>;
}

function Code({ caption, address }: { caption: string; address: string }) {
  return (
    <figure className={styles.code}>
      <QrCode text={address} label={`${caption}. QR code`} />
      <figcaption><b>{caption}</b><span>{address}</span></figcaption>
    </figure>
  );
}

function NumberField({ screen, value, onValue }: Pick<Props, 'screen'> & { value: string; onValue: (next: string) => void }) {
  const { device, login, problem } = screen.number ?? { device: '', login: '' };
  return (
    <div className={styles.number}>
      <label htmlFor="pair-number">Number on your {device}</label>
      <input id="pair-number" data-first-focus autoComplete="off" inputMode="numeric" value={value} aria-describedby="pair-who" aria-invalid={problem ? true : undefined} onChange={e => onValue(cleanNumber(e.target.value))} />
      {problem && <p className={styles.problem} role="alert">{problem}</p>}
      <p id="pair-who" className={styles.who}>{device}, signed in as {login}</p>
    </div>
  );
}

function Acts({ screen, busy = false, onAct, onLeave, ready }: Props & { ready: boolean }) {
  const { number, main, other, leave } = screen;
  return (
    <div className={styles.acts}>
      {number
        ? <Button type="submit" tone="primary" size="large" busy={busy} disabled={!ready}>{main.label}</Button>
        : <Button tone={screen.waiting ? 'plain' : 'primary'} size="large" busy={busy} onClick={() => onAct(main.do)}>{main.label}</Button>}
      {other && <Button size="large" tone="quiet" onClick={() => onAct(other.do)}>{other.label}</Button>}
      {leave && <Button size="large" tone="quiet" disabled={busy} onClick={() => onLeave(leave)}>{LEAVE[leave]}</Button>}
    </div>
  );
}

function Body(props: Props) {
  const { screen, inDialog = false, onAct } = props;
  const [value, setValue] = useState('');
  const Title = inDialog ? 'h2' : 'h1';
  const Box = screen.number ? 'form' : 'div';
  const send = (event: FormEvent) => {
    event.preventDefault();
    if (value.length === 6) onAct(screen.main.do, value);
  };
  return (
    <Box className={styles.body} {...(screen.number && { onSubmit: send })}>
      <div className={styles.middle}>
        {screen.id === 'connected' && <Tick />}
        <Title className={styles.title} tabIndex={-1} {...(!screen.number && { 'data-first-focus': true })}>{screen.title}</Title>
        <p className={styles.lead}>{screen.lead}</p>
        {screen.code && <Code {...screen.code} />}
        {screen.number && <NumberField screen={screen} value={value} onValue={setValue} />}
      </div>
      <Acts {...props} ready={value.length === 6} />
      <Hint id={screen.id} hint={screen.hint} />
    </Box>
  );
}

export function PhoneSetup(props: Props) {
  const { screen, inDialog = false } = props;
  return (
    <div className={styles.setup} data-dialog={inDialog || undefined}>
      <div className={styles.doneSlot}><Done lines={screen.done} /></div>
      <Stage id={screen.id}><Body {...props} /></Stage>
    </div>
  );
}
