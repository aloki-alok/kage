import { useState, type FormEvent } from 'react';
import { Button } from '../design/Button.tsx';
import { Icon } from '../design/Icon.tsx';
import { QrCode } from '../design/QrCode.tsx';
import { cleanNumber, type ComputerAction, type ComputerScreen } from '../hub-client/phone-setup.ts';
import { Hint, Stage, Tick } from './PhoneStage.tsx';
import styles from './PhoneSetup.module.css';

type Props = { screen: ComputerScreen; inDialog?: boolean; busy?: boolean; onAct: (action: ComputerAction, number?: string) => void; onLater: () => void };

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

function NumberForm({ screen, busy, onAct }: Pick<Props, 'screen' | 'busy' | 'onAct'>) {
  const [value, setValue] = useState('');
  const { device, login, problem } = screen.number ?? { device: '', login: '' };
  const send = (event: FormEvent) => {
    event.preventDefault();
    if (value.length === 6) onAct(screen.main.do, value);
  };
  return (
    <form className={styles.number} onSubmit={send}>
      <label htmlFor="pair-number">Number on your {device}</label>
      <input id="pair-number" data-first-focus autoFocus inputMode="numeric" autoComplete="off" enterKeyHint="done" value={value} aria-invalid={problem ? true : undefined} aria-describedby="pair-who" onChange={event => setValue(cleanNumber(event.target.value))} />
      {problem && <p className={styles.problem} role="alert">{problem}</p>}
      <p id="pair-who" className={styles.who}>{device}, signed in as {login}</p>
      <Button type="submit" tone="primary" size="large" busy={busy ?? false} disabled={value.length !== 6}>{screen.main.label}</Button>
    </form>
  );
}

function Acts({ screen, busy = false, onAct, onLater }: Props) {
  return (
    <div className={styles.acts}>
      {!screen.number && <Button tone={screen.waiting ? 'plain' : 'primary'} size="large" busy={busy} onClick={() => onAct(screen.main.do)}>{screen.main.label}</Button>}
      {screen.other && <Button size="large" tone="quiet" onClick={() => screen.other && onAct(screen.other.do)}>{screen.other.label}</Button>}
      {screen.skippable && <Button size="large" tone="quiet" onClick={onLater}>Not now</Button>}
    </div>
  );
}

export function PhoneSetup(props: Props) {
  const { screen, inDialog = false } = props;
  const Title = inDialog ? 'h2' : 'h1';
  return (
    <div className={styles.setup} data-dialog={inDialog || undefined}>
      <Done lines={screen.done} />
      <Stage id={screen.id}>
        <div className={styles.body}>
          {screen.id === 'connected' && <Tick />}
          <Title className={styles.title} tabIndex={-1} {...(!screen.number && { 'data-first-focus': true })}>{screen.title}</Title>
          <p className={styles.lead}>{screen.lead}</p>
          {screen.code && <Code {...screen.code} />}
          {screen.number && <NumberForm screen={screen} busy={props.busy ?? false} onAct={props.onAct} />}
          <Acts {...props} />
          <Hint id={screen.id} hint={screen.hint} />
        </div>
      </Stage>
    </div>
  );
}
