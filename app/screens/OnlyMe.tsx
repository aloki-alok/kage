import { useEffect, useState } from 'react';
import { TEACH_LINES, type VoicesView, type Whose } from '../../src/core/app-contract.ts';
import { Button } from '../design/Button.tsx';
import { Dialog, Sheet } from '../design/Dialog.tsx';
import { FormGroup, FormRow } from '../design/Form.tsx';
import { Switch } from '../design/Switch.tsx';
import { TalkWave } from '../design/TalkWave.tsx';
import { TextField } from '../design/TextField.tsx';
import { there } from '../hub-client/computer.ts';
import { forgetVoice, loadVoices, onlyMe, teachVoice, whoIsKnown, whoseVoice, whoWords } from '../hub-client/known-voices.ts';
import { useVoiceEar } from './useVoiceEar.ts';
import styles from './OnlyMe.module.css';

const whyOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

function useVoices() {
  const [view, setView] = useState<VoicesView>(), [trouble, setTrouble] = useState<string>();
  const run = async (step: Promise<VoicesView>) => {
    try { setView(await step); setTrouble(undefined); return true; } catch (e) { setTrouble(whyOf(e)); return false; }
  };
  useEffect(() => { void run(loadVoices()); }, []);
  return { view, trouble, run };
}
type Voices = ReturnType<typeof useVoices>;

function Reading({ name, run, onDone, onBack, trouble: refused }: { onBack?: (() => void) | undefined; name?: string | undefined; run: Voices['run']; trouble?: string | undefined; onDone: () => void }) {
  const ear = useVoiceEar(), [saving, setSaving] = useState(false), trouble = ear.trouble ?? (ear.open || saving ? undefined : refused);
  const done = async () => {
    const clip = ear.stop();
    if (!clip) return;
    setSaving(true);
    const kept = await run(teachVoice(clip, name));
    setSaving(false);
    if (kept) onDone();
  };
  return (
    <div className={styles.reading}>
      <p className={styles.lead}>{name ? `${name} reads this out loud, alone.` : 'Read this out loud, in a quiet room.'}</p>
      {TEACH_LINES.map(line => <p key={line} className={styles.line}>{line}</p>)}
      <div className={styles.acts}>
        {ear.open ? <Button tone="primary" onClick={() => void done()}>Done reading</Button> : <Button tone="primary" busy={saving} onClick={() => void ear.start()}>{saving ? 'Learning the voice' : 'Start reading'}</Button>}
        {onBack && !saving && <Button tone="ghost" onClick={onBack}>Cancel</Button>}
        {ear.open && <span className={styles.wave}><TalkWave level={ear.level} /></span>}
      </div>
      {ear.open && <p role="status" className={styles.lead}>Listening. Read all three, then press Done reading.</p>}
      {trouble && <p role="alert" className={styles.trouble}>{trouble}</p>}
    </div>
  );
}

function TryIt() {
  const [heard, setHeard] = useState<Whose>(), [trouble, setTrouble] = useState<string>();
  const ear = useVoiceEar(clip => { void whoseVoice(clip).then(whose => { if (whose) setHeard(whose); setTrouble(undefined); }, (e: unknown) => setTrouble(whyOf(e))); });
  const start = () => { setHeard(undefined); void ear.start(); }, wrong = ear.trouble ?? trouble;
  return (
    <FormGroup>
      <FormRow short flush label="Try it" description={!ear.open && 'Take turns talking and see who Kage hears'} below={ear.open && <p className={styles.verdict} role="status" data-mine={heard?.mine}>{heard ? whoWords(heard) : 'Say something, then pause'}</p>}>
        {ear.open && <span className={styles.wave}><TalkWave level={ear.level} count={8} /></span>}
        <Button size="small" onClick={ear.open ? ear.stop : start}>{ear.open ? 'Stop' : 'Try'}</Button>
      </FormRow>
      {wrong && <FormRow label="Could not listen" tone="trouble" description={<span role="alert">{wrong}</span>} />}
    </FormGroup>
  );
}

function People({ view, run, onTeach }: { view: VoicesView; run: Voices['run']; onTeach: (name?: string) => void }) {
  const [typed, setTyped] = useState(''), name = typed.trim();
  return (
    <FormGroup title="Voices Kage knows" note="Adding someone who sounds like you helps Kage tell you apart. Ask them first.">
      <FormRow label="You"><Button size="small" onClick={() => onTeach()}>Teach again</Button></FormRow>
      {view.others.map(other => <FormRow key={other} label={other}><Button size="small" aria-label={`Remove ${other}`} onClick={() => void run(forgetVoice(other))}>Remove</Button></FormRow>)}
      <FormRow label="Someone else">
        <TextField label="Their name" placeholder="Their name" value={typed} maxLength={40} onChange={e => setTyped(e.target.value)} />
        <Button size="small" disabled={!name} onClick={() => onTeach(name)}>Add</Button>
      </FormRow>
    </FormGroup>
  );
}

const KEPT = () => `Kept on ${there('this Mac')} only. A recording of you can fool it, so it is never used as a password.`;

function ForgetAll({ others, onYes }: { others: number; onYes: () => void }) {
  const [asking, setAsking] = useState(false);
  return (
    <FormGroup note={KEPT()}>
      <FormRow label="Forget every voice"><Button size="small" onClick={() => setAsking(true)}>Forget</Button></FormRow>
      <Dialog open={asking} onOpenChange={setAsking} title="Forget every voice?" description={`Kage deletes your voice${others ? ` and ${others} more` : ''}, and listens to everyone again. You can teach it again later.`} footer={<><Button tone="outline" onClick={() => setAsking(false)}>Cancel</Button><Button tone="destructive" onClick={() => { setAsking(false); onYes(); }}>Forget</Button></>} />
    </FormGroup>
  );
}

function VoicesSheet({ voices: { view, run, trouble }, onClose }: { voices: Voices; onClose: () => void }) {
  const [who, setWho] = useState<{ name?: string | undefined }>(), taught = view?.taught === true;
  const reading = who ?? (taught ? undefined : {});
  return (
    <Sheet open onOpenChange={open => { if (!open) onClose(); }} title="Only listen to me" description={reading ? KEPT() : 'Kage ignores the TV and other people in a call.'}>
      <div className={styles.sheet}>
        {reading ? <Reading name={reading.name} run={run} trouble={trouble} onDone={() => setWho(undefined)} onBack={taught ? () => setWho(undefined) : undefined} /> : view && <>
          <FormGroup><FormRow label="Only listen to me" description={whoIsKnown(view)}><Switch label="Only listen to me" checked={view.on} onChange={on => void run(onlyMe(on))} /></FormRow></FormGroup>
          <TryIt />
          <People view={view} run={run} onTeach={name => setWho({ name })} />
          <ForgetAll others={view.others.length} onYes={() => void run(forgetVoice())} />
          {trouble && <p role="alert" className={styles.trouble}>{trouble}</p>}
        </>}
      </div>
    </Sheet>
  );
}

export function OnlyMeRow() {
  const voices = useVoices(), [open, setOpen] = useState(false), { view, trouble, run } = voices;
  return (
    <FormRow short label="Only listen to me" tone={trouble && !open ? 'trouble' : undefined} info="Kage learns how you sound, then ignores the TV and other people in a call. It does not check the words." description={open ? undefined : trouble ?? (view?.taught && whoIsKnown(view))}>
      {view && <Button size="small" onClick={() => setOpen(true)}>{view.taught ? 'Voices' : 'Set up'}</Button>}
      {view?.taught && <Switch label="Only listen to me" checked={view.on} onChange={on => void run(onlyMe(on))} />}
      {open && <VoicesSheet voices={voices} onClose={() => setOpen(false)} />}
    </FormRow>
  );
}
