import { useState } from 'react';
import { copyText } from '../host/prefs.ts';
import { Button } from '../design/Button.tsx';
import { FormGroup, FormRow } from '../design/Form.tsx';
import { Select } from '../design/Select.tsx';
import { Switch } from '../design/Switch.tsx';
import { TextArea, TextField } from '../design/TextField.tsx';
import { choicesOf, emptyMeans, saveOption, startingValue, unitOf, type OptionRow } from '../hub-client/options.ts';
import { runKage, type AppReport, type AppRun } from '../hub-client/run.ts';
import { RunReport } from './RunReport.tsx';
import styles from './Options.module.css';

type RowProps = { option: OptionRow; onSaved: () => void };
type Note = { text: string; bad?: boolean; made?: string };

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
  const shared = { label: option.label, disabled: busy, bad, value: typed ?? now, placeholder: emptyMeans(option), spellCheck: false, autoCapitalize: 'none', autoCorrect: 'off', onBlur: () => void done() } as const;
  if (option.kind === 'list') return <TextArea {...shared} rows={3} onChange={e => setTyped(e.target.value)} />;
  return <TextField {...shared} unit={unitOf(option.key)} inputMode={option.kind === 'number' ? 'decimal' : 'text'} onChange={e => setTyped(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />;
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
  const [sure, setSure] = useState(false), choices = choicesOf(option);
  if (choices) return <Select label={option.label} value={startingValue(option)} options={choices} onChange={value => void save(value)} />;
  switch (option.kind) {
    case 'switch': return <Switch label={option.label} checked={(option.value ?? option.fallback) === true} disabled={busy} onChange={on => void save(on)} />;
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
  return <FormRow label={option.label} info={option.hint} below={said} short={option.kind === 'number' || Boolean(option.choices)}><Control option={option} busy={busy} note={note} save={save} /></FormRow>;
}

export const OptionRows = ({ options, onSaved }: { options: readonly OptionRow[]; onSaved: () => void }) => options.map(o => <OptionRowView key={o.key} option={o} onSaved={onSaved} />);

export function OptionGroup({ options, onSaved }: { options: readonly OptionRow[]; onSaved: () => void }) {
  return options.length ? <FormGroup><OptionRows options={options} onSaved={onSaved} /></FormGroup> : null;
}

export function RunRow({ run, label, info, description, action, onDone }: { run: AppRun; label: string; info?: string; description?: string; action: string; onDone?: (report: AppReport) => void }) {
  const [busy, setBusy] = useState(false), [report, setReport] = useState<AppReport>();
  const go = async (next: AppRun) => { setBusy(true); setReport(undefined); const got = await runKage(next); setReport(got); setBusy(false); onDone?.(got); };
  return (
    <FormRow label={label} info={info} description={description} below={report && <RunReport report={report} onRun={next => void go(next)} />}>
      <Button size="small" busy={busy} onClick={() => void go(run)}>{action}</Button>
    </FormRow>
  );
}
