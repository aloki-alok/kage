import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Button } from './Button.tsx';
import { ignoreHeldKey, useAskTwice } from './ask-twice.ts';
import { ACCENTS, ACCENT_NAMES } from './accent.ts';
import { askDraft } from './ask-draft.ts';
import { BottomSheet } from './BottomSheet.tsx';
import { CHAT_ICONS } from './chat-icons.ts';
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

type More = Extract<MenuEntry, { kind: 'more' }>;

function Entry({ entry, done, onAsk, onMore }: { entry: MenuEntry; done: () => void; onAsk: (ask: MenuAsk) => void; onMore: (label: string) => void }) {
  switch (entry.kind) {
    case 'separator': return <hr className={styles.sep} />;
    case 'more': return <button type="button" className={styles.item} onClick={() => onMore(entry.label)}><span className={styles.text}>{entry.label}</span><Icon name="next" size={16} /></button>;
    case 'label': return <p className={styles.label}>{entry.text}</p>;
    case 'note': return <p className={styles.note}>{entry.text}</p>;
    case 'colors': return (
      <div className={styles.picks} role="group" aria-label={entry.label} data-colors>
        {ACCENTS.map(a => <button key={a} type="button" className={styles.color} data-accent={a} aria-label={ACCENT_NAMES[a]} aria-pressed={a === entry.value} onClick={() => entry.onPick(a)}><i /></button>)}
      </div>
    );
    case 'icons': return (
      <div className={styles.picks} role="group" aria-label={entry.label} data-accent={entry.accent}>
        {CHAT_ICONS.map(({ name, title }) => <button key={name} type="button" className={styles.icon} aria-label={title} aria-pressed={name === entry.value} onClick={() => entry.onPick(name)}><Icon name={name} size={20} /></button>)}
      </div>
    );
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
  const [more, setMore] = useState<string>();
  const page = items.find((entry): entry is More => entry.kind === 'more' && entry.label === more);
  const change = (next: boolean) => { if (next) { setAsk(undefined); setMore(undefined); } setOwn(next); onOpenChange?.(next); };
  const askNow = (next: MenuAsk) => flushSync(() => setAsk(next));
  return (
    <BottomSheet open={open ?? own} onOpenChange={change} trigger={trigger} title={ask?.title ?? page?.label ?? 'Options'} hideTitle={!ask && !page}>
      {ask ? <Ask ask={ask} done={() => change(false)} /> : <div className={styles.list}>{(page?.items ?? items).map((entry, i) => <Entry key={i} entry={entry} done={() => change(false)} onAsk={askNow} onMore={setMore} />)}</div>}
    </BottomSheet>
  );
}
