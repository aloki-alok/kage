import type { ReactNode } from 'react';
import { DropdownMenu } from 'radix-ui';
import { Kbd } from './Button.tsx';
import styles from './Menu.module.css';

export type MenuEntry =
  | { kind?: 'item'; label: string; onSelect: () => void; shortcut?: string; disabled?: boolean; checked?: boolean; lead?: ReactNode }
  | { kind: 'separator' }
  | { kind: 'label'; text: string }
  | { kind: 'note'; text: string };

type MenuProps = { trigger: ReactNode; items: readonly MenuEntry[]; open?: boolean; onOpenChange?: (open: boolean) => void; align?: 'start' | 'end' };

export function Menu({ trigger, items, open, onOpenChange, align = 'end' }: MenuProps) {
  return (
    <DropdownMenu.Root open={open} onOpenChange={onOpenChange} modal={false}>
      <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className={styles.menu} align={align} sideOffset={6} collisionPadding={8}>
          {items.map((entry, i) => {
            if (entry.kind === 'separator') return <DropdownMenu.Separator key={i} className={styles.sep} />;
            if (entry.kind === 'label') return <DropdownMenu.Label key={i} className={styles.label}>{entry.text}</DropdownMenu.Label>;
            if (entry.kind === 'note') return <p key={i} className={styles.note}>{entry.text}</p>;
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
