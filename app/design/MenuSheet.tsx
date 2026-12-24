import { useState, type ReactNode } from 'react';
import { ACCENTS, ACCENT_NAMES } from './accent.ts';
import { BottomSheet } from './BottomSheet.tsx';
import { CHAT_ICONS } from './chat-icons.ts';
import { Icon } from './Icon.tsx';
import type { MenuEntry } from './Menu.tsx';
import styles from './MenuSheet.module.css';

function Entry({ entry, done }: { entry: MenuEntry; done: () => void }) {
  switch (entry.kind) {
    case 'separator': return <hr className={styles.sep} />;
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
    default: return (
      <button type="button" className={styles.item} disabled={entry.disabled} aria-pressed={entry.checked} onClick={() => { done(); entry.onSelect(); }}>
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
  const change = (next: boolean) => { setOwn(next); onOpenChange?.(next); };
  return (
    <BottomSheet open={open ?? own} onOpenChange={change} trigger={trigger} title="Options" hideTitle>
      <div className={styles.list}>{items.map((entry, i) => <Entry key={i} entry={entry} done={() => change(false)} />)}</div>
    </BottomSheet>
  );
}
