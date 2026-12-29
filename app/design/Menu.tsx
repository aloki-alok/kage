import { useId, type ReactNode } from 'react';
import { DropdownMenu } from 'radix-ui';
import { ignoreHeldKey, useAskTwice } from './ask-twice.ts';
import { Kbd } from './Button.tsx';
import { MenuSheet } from './MenuSheet.tsx';
import { usePhone } from './phone.ts';
import styles from './Menu.module.css';

export type MenuAsk = { title: string; value: string; onDone: (typed: string) => void };
export type AskFirst = { label: string; warning: string };
export type MenuEntry =
  | { kind?: 'item'; label: string; onSelect: () => void; askFirst?: AskFirst; ask?: MenuAsk; shortcut?: string; disabled?: boolean; checked?: boolean; lead?: ReactNode }
  | { kind: 'separator' }
  | { kind: 'label'; text: string }
  | { kind: 'note'; text: string };

type Item = Extract<MenuEntry, { label: string; onSelect: () => void }>;

function AskingItem({ entry, askFirst }: { entry: Item; askFirst: AskFirst }) {
  const { asked, press } = useAskTwice(), warning = useId();
  return (
    <>
      {asked && <p id={warning} role="alert" className={styles.note}>{askFirst.warning}</p>}
      <DropdownMenu.Item className={styles.item} aria-describedby={asked ? warning : undefined} onKeyDown={ignoreHeldKey} onSelect={event => { if (press()) entry.onSelect(); else event.preventDefault(); }}>
        <span className={styles.text}>{asked ? askFirst.label : entry.label}</span>
      </DropdownMenu.Item>
    </>
  );
}

type MenuProps = { trigger: ReactNode; items: readonly MenuEntry[]; open?: boolean; onOpenChange?: (open: boolean) => void; align?: 'start' | 'end' };

export function Menu(props: MenuProps) {
  return usePhone() ? <MenuSheet {...props} /> : <Dropdown {...props} />;
}

function Dropdown({ trigger, items, open, onOpenChange, align = 'end' }: MenuProps) {
  return (
    <DropdownMenu.Root open={open} onOpenChange={onOpenChange} modal={false}>
      <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className={styles.menu} align={align} sideOffset={6} collisionPadding={8}>
          {items.map((entry, i) => {
            if (entry.kind === 'separator') return <DropdownMenu.Separator key={i} className={styles.sep} />;
            if (entry.kind === 'label') return <DropdownMenu.Label key={i} className={styles.label}>{entry.text}</DropdownMenu.Label>;
            if (entry.kind === 'note') return <p key={i} className={styles.note}>{entry.text}</p>;
            if (entry.askFirst) return <AskingItem key={i} entry={entry} askFirst={entry.askFirst} />;
            return (
              <DropdownMenu.Item key={i} className={styles.item} onSelect={entry.onSelect} disabled={entry.disabled} data-checked={entry.checked}>
                {entry.checked !== undefined && <span className={styles.radio} aria-hidden><i /></span>}
                {entry.lead}
                <span className={styles.text}>{entry.label}</span>
                {entry.shortcut && <Kbd>{entry.shortcut}</Kbd>}
              </DropdownMenu.Item>
            );
          })}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
