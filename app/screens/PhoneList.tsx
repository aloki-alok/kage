import { useId, useState, type FormEvent } from 'react';
import type { PhoneView } from '../../src/core/app-contract.ts';
import { IconTile } from '../design/Avatar.tsx';
import { Button } from '../design/Button.tsx';
import { FormGroup, FormRow } from '../design/Form.tsx';
import { useName } from '../design/named.ts';
import { TextField } from '../design/TextField.tsx';
import { sinceLabel } from '../hub-client/age-label.ts';
import type { usePhoneView } from './usePhoneView.ts';
import styles from './PhoneSection.module.css';

type Change = ReturnType<typeof usePhoneView>['change'];
type Phone = PhoneView['phones'][number];

function Renaming({ phone, change, onDone }: { phone: Phone; change: Change; onDone: () => void }) {
  const [name, setName] = useState(phone.name);
  const save = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim()) void change('rename', { id: phone.id, name }).then(view => { if (view) onDone(); });
  };
  return (
    <FormRow lead={<IconTile name="phone" />} label={phone.name}>
      <form className={styles.rename} onSubmit={save}>
        <TextField label="Phone name" autoFocus value={name} maxLength={40} onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') onDone(); }} />
        <Button type="submit" tone="primary" disabled={!name.trim()}>Save</Button>
        <Button tone="quiet" onClick={onDone}>Cancel</Button>
      </form>
    </FormRow>
  );
}

function PhoneRow({ phone, busy, change }: { phone: Phone; busy: boolean; change: Change }) {
  const [mode, setMode] = useState<'rest' | 'renaming' | 'removing'>('rest');
  const [back, setBack] = useState<'rename' | 'remove'>();
  const question = useId();
  const rest = (from: 'rename' | 'remove') => { setBack(from); setMode('rest'); };
  if (mode === 'renaming') return <Renaming phone={phone} change={change} onDone={() => rest('rename')} />;
  const asking = mode === 'removing';
  return (
    <FormRow lead={<IconTile name="phone" />} label={phone.name} description={asking ? <span id={question}>Remove {phone.name}?</span> : `Last here ${sinceLabel(phone.seenAt, Date.now())}`}>
      {asking ? (
        <>
          <Button key="remove" tone="destructive" disabled={busy} aria-describedby={question} onClick={() => void change('remove', { id: phone.id })}>Remove</Button>
          <Button key="keep" autoFocus aria-describedby={question} onClick={() => rest('remove')}>Keep</Button>
        </>
      ) : (
        <>
          <Button key="rename" autoFocus={back === 'rename'} onClick={() => setMode('renaming')}>Rename</Button>
          <Button key="ask" autoFocus={back === 'remove'} aria-label={`Remove ${phone.name}`} onClick={() => setMode('removing')}>Remove</Button>
        </>
      )}
    </FormRow>
  );
}

export function PhoneList({ view, busy, change, onAdd }: { view: PhoneView; busy: boolean; change: Change; onAdd: () => void }) {
  const name = useName();
  return (
    <>
      <FormGroup landing title="Your phones" note={`Phones reach ${name} only while the computer is awake. One that is not used for 60 days is removed.`}>
        {view.phones.map(phone => <PhoneRow key={phone.id} phone={phone} busy={busy} change={change} />)}
      </FormGroup>
      <FormGroup>
        <FormRow label="Add another phone"><Button onClick={onAdd}>Add</Button></FormRow>
        <FormRow label="Turn off phones" description="No phone gets in until you turn this on again."><Button disabled={busy} onClick={() => void change('off')}>Turn off</Button></FormRow>
      </FormGroup>
    </>
  );
}
