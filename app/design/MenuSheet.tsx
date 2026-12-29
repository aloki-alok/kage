import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Button } from './Button.tsx';
import { ignoreHeldKey, useAskTwice } from './ask-twice.ts';
import { askDraft } from './ask-draft.ts';
import { BottomSheet } from './BottomSheet.tsx';
import { Icon } from './Icon.tsx';
import type { AskFirst, MenuAsk, MenuEntry } from './Menu.tsx';
import styles from './MenuSheet.module.css';

function Ask({ ask, done }: { ask: MenuAsk; done: () => void }) {
  const draft = askDraft(ask.title, ask.value), [value, setValue] = useState(draft.value);
  const type = (typed: string) => { draft.keep(typed); setValue(typed); };
  const save = (event: FormEvent) => { event.preventDefault(); draft.drop(); done(); ask.onDone(value); };
  return (
    <form className={styles.ask} onSubmit={save}>
      <input aria-label={ask.title} enterKeyHint="done" autoFocus value={value} onFocus={event => event.target.select()} onChange={event => type(event.target.value)} />
      <Button type="submit" tone="default" size="large">Save</Button>
    </form>
  );
}

function AskingItem({ label, askFirst, go }: { label: string; askFirst: AskFirst; go: () => void }) {
  const { asked, press } = useAskTwice(), warning = useId();
  return (
    <>
      {asked && <p id={warning} role="alert" className={styles.note}>{askFirst.warning}</p>}
      <button type="button" className={styles.item} aria-describedby={asked ? warning : undefined} onKeyDown={ignoreHeldKey} onClick={() => { if (press()) go(); }}><span className={styles.text}>{asked ? askFirst.label : label}</span></button>
    </>
  );
}

function Entry({ entry, done, onAsk }: { entry: MenuEntry; done: () => void; onAsk: (ask: MenuAsk) => void }) {
  switch (entry.kind) {
    case 'separator': return <hr className={styles.sep} />;
    case 'label': return <p className={styles.label}>{entry.text}</p>;
    case 'note': return <p className={styles.note}>{entry.text}</p>;
    default: return entry.askFirst ? <AskingItem label={entry.label} askFirst={entry.askFirst} go={() => { done(); entry.onSelect(); }} /> : (
      <button type="button" className={styles.item} disabled={entry.disabled} aria-pressed={entry.checked} onClick={() => { if (entry.ask) return onAsk(entry.ask); done(); entry.onSelect(); }}>
        {entry.lead}
        <span className={styles.text}>{entry.label}</span>
        {entry.checked && <Icon name="done" size={18} />}
      </button>
    );
  }
}

type Props = { trigger: ReactNode; items: readonly MenuEntry[]; open?: boolean | undefined; onOpenChange?: ((open: boolean) => void) | undefined };

export function MenuSheet({ trigger, items, open, onOpenChange }: Props) {
  const [own, setOwn] = useState(false);
  const [ask, setAsk] = useState<MenuAsk>();
  const change = (next: boolean) => { if (next) setAsk(undefined); setOwn(next); onOpenChange?.(next); };
  const askNow = (next: MenuAsk) => flushSync(() => setAsk(next));
  return (
    <BottomSheet open={open ?? own} onOpenChange={change} trigger={trigger} title={ask?.title ?? 'Options'} hideTitle={!ask}>
      {ask ? <Ask ask={ask} done={() => change(false)} /> : <div className={styles.list}>{items.map((entry, i) => <Entry key={i} entry={entry} done={() => change(false)} onAsk={askNow} />)}</div>}
    </BottomSheet>
  );
}
