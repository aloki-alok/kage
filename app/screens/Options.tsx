import { useState } from 'react';
import { copyText } from '../host/prefs.ts';
import { Button } from '../design/Button.tsx';
import { FormGroup, FormRow } from '../design/Form.tsx';
import { Select } from '../design/Select.tsx';
import { Switch } from '../design/Switch.tsx';
import { TextArea, TextField } from '../design/TextField.tsx';
import { emptyMeans, saveOption, startingValue, unitOf, type OptionRow } from '../hub-client/options.ts';
import { runKage, type AppReport, type AppRun } from '../hub-client/run.ts';
import { RunReport } from './RunReport.tsx';
import styles from './Options.module.css';

type RowProps = { option: OptionRow; onSaved: () => void };
type Note = { text: string; bad?: boolean; made?: string };

const CHOICE_WORDS: Record<string, string> = { auto: 'Automatic', socket: 'Direct connection', http: 'Web address', telnyx: 'Telnyx', twilio: 'Twilio', teammates: 'Teammates only', true: 'Everyone', false: 'Nobody', haiku: 'Haiku', sonnet: 'Sonnet', opus: 'Opus', fable: 'Fable' };

function useSave(option: OptionRow, onSaved: () => void) {
  const [busy, setBusy] = useState(false), [note, setNote] = useState<Note>();
  const save = async (value: string | boolean) => {
    setBusy(true);
    setNote(undefined);
    const got = await saveOption(option.key, value);
    setBusy(false);
    setNote(got.ok ? { text: got.text, ...(got.made && { made: got.made }) } : { text: got.why, bad: true });
    if (got.ok) onSaved();
    return got.ok;
  };
  return { busy, note, save };
}

function Typed({ option, busy, bad, save }: { option: OptionRow; busy: boolean; bad?: boolean; save: (value: string) => Promise<boolean> }) {
  const [typed, setTyped] = useState<string>(), now = startingValue(option);
  const done = async () => {
    if (typed === undefined || typed.trim() === now) return setTyped(undefined);
    if (await save(typed)) setTyped(undefined);
  };
  const unit = unitOf(option.key);
  const shared = { label: unit ? `${option.label}, ${unit}` : option.label, disabled: busy, bad, value: typed ?? now, placeholder: emptyMeans(option), spellCheck: false, autoCapitalize: 'none', autoCorrect: 'off', onBlur: () => void done() } as const;
  if (option.kind === 'list') return <TextArea {...shared} rows={3} onChange={e => setTyped(e.target.value)} />;
  const field = <TextField {...shared} inputMode={option.kind === 'number' ? 'decimal' : 'text'} onChange={e => setTyped(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />;
  return unit ? <>{field}<span aria-hidden="true">{unit}</span></> : field;
}

function Secret({ option, busy, save }: { option: OptionRow; busy: boolean; save: (value: string) => Promise<boolean> }) {
  const [typed, setTyped] = useState('');
  const send = async () => { if (typed.trim() && await save(typed)) setTyped(''); };
  return <>
    <TextField type="password" autoComplete="off" label={option.label} placeholder={option.saved ? 'Saved' : 'Paste it here'} value={typed} disabled={busy} onChange={e => setTyped(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void send(); }} />
    <Button size="small" busy={busy} disabled={!typed.trim()} onClick={() => void send()}>{option.saved ? 'Replace' : 'Save'}</Button>
  </>;
}

function Control({ option, busy, note, save }: { option: OptionRow; busy: boolean; note?: Note; save: (value: string | boolean) => Promise<boolean> }) {
  const [sure, setSure] = useState(false);
  switch (option.kind) {
    case 'switch': return <Switch label={option.label} checked={(option.value ?? option.fallback) === true} disabled={busy} onChange={on => void save(on)} />;
    case 'choice': return <Select label={option.label} value={startingValue(option)} options={(option.choices ?? []).map(value => ({ value, label: CHOICE_WORDS[value] ?? value }))} onChange={value => void save(value)} />;
    case 'secret': return <Secret option={option} busy={busy} save={save} />;
    case 'made': return <Button size="small" busy={busy} onClick={() => { if (option.saved && !sure) return setSure(true); setSure(false); void save(true); }}>{sure ? 'The old one stops. Make it?' : option.saved ? 'Make a new one' : 'Make one'}</Button>;
    default: return <Typed key={startingValue(option)} option={option} busy={busy} bad={note?.bad} save={save} />;
  }
}

function MadeToken({ token }: { token: string }) {
  const [copied, setCopied] = useState(false);
  return <span className={styles.made}><code>{token}</code><Button size="small" onClick={() => void copyText(token).then(setCopied)}>{copied ? 'Copied' : 'Copy'}</Button></span>;
}

function OptionRowView({ option, onSaved }: RowProps) {
  const { busy, note, save } = useSave(option, onSaved);
  const said = note && <div className={note.bad ? styles.bad : styles.said} role={note.bad ? 'alert' : 'status'}>{note.text}{note.made && <MadeToken token={note.made} />}</div>;
  return <FormRow label={option.label} description={option.hint} below={said} short={option.kind === 'number' || option.kind === 'choice'}><Control option={option} busy={busy} note={note} save={save} /></FormRow>;
}

export const OptionRows = ({ options, onSaved }: { options: readonly OptionRow[]; onSaved: () => void }) => options.map(o => <OptionRowView key={o.key} option={o} onSaved={onSaved} />);

export function OptionGroup({ options, onSaved }: { options: readonly OptionRow[]; onSaved: () => void }) {
  return options.length ? <FormGroup><OptionRows options={options} onSaved={onSaved} /></FormGroup> : null;
}

export function RunRow({ run, label, description, action, onDone }: { run: AppRun; label: string; description?: string; action: string; onDone?: () => void }) {
  const [busy, setBusy] = useState(false), [report, setReport] = useState<AppReport>();
  const go = async (next: AppRun) => { setBusy(true); setReport(undefined); setReport(await runKage(next)); setBusy(false); onDone?.(); };
  return (
    <FormRow label={label} description={description} below={report && <RunReport report={report} onRun={next => void go(next)} />}>
      <Button size="small" busy={busy} onClick={() => void go(run)}>{action}</Button>
    </FormRow>
  );
}
