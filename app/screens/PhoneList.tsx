import { useState, type FormEvent } from 'react';
import type { PhoneView } from '../../src/core/app-contract.ts';
import { IconTile } from '../design/Avatar.tsx';
import { Button } from '../design/Button.tsx';
import { FormGroup, FormRow } from '../design/Form.tsx';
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
  const rest = () => setMode('rest');
  if (mode === 'renaming') return <Renaming phone={phone} change={change} onDone={rest} />;
  return (
    <FormRow lead={<IconTile name="phone" />} label={phone.name} description={`Last here ${sinceLabel(phone.seenAt, Date.now())}`}>
      {mode === 'rest' ? (
        <>
          <Button key="rename" onClick={() => setMode('renaming')}>Rename</Button>
          <Button key="ask" aria-label={`Remove ${phone.name}`} onClick={() => setMode('removing')}>Remove</Button>
        </>
      ) : (
        <>
          <Button key="remove" tone="destructive" disabled={busy} aria-label={`Remove ${phone.name} now`} onClick={() => void change('remove', { id: phone.id })}>Remove</Button>
          <Button key="keep" autoFocus onClick={rest}>Keep</Button>
        </>
      )}
    </FormRow>
  );
}

export function PhoneList({ view, busy, change, onAdd }: { view: PhoneView; busy: boolean; change: Change; onAdd: () => void }) {
  return (
    <>
      <FormGroup title="Your phones" note="Phones reach Kage only while the computer is awake. One that is not used for 60 days is removed.">
        {view.phones.map(phone => <PhoneRow key={phone.id} phone={phone} busy={busy} change={change} />)}
      </FormGroup>
      <FormGroup>
        <FormRow label="Add another phone"><Button onClick={onAdd}>Add</Button></FormRow>
        <FormRow label="Turn off phones" description="No phone gets in until you turn this on again."><Button disabled={busy} onClick={() => void change('off')}>Turn off</Button></FormRow>
      </FormGroup>
    </>
  );
}
