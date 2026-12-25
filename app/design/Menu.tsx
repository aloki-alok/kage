import type { ReactNode } from 'react';
import { DropdownMenu } from 'radix-ui';
import { ACCENTS, ACCENT_NAMES, isAccent, type Accent } from './accent.ts';
import { CHAT_ICONS, isChatIcon, type ChatIcon } from './chat-icons.ts';
import { Icon } from './Icon.tsx';
import type { IconName } from './icons.ts';
import { Kbd } from './Button.tsx';
import { MenuSheet } from './MenuSheet.tsx';
import { usePhone } from './phone.ts';
import styles from './Menu.module.css';

export type MenuAsk = { title: string; value: string; onDone: (typed: string) => void };
export type MenuEntry =
  | { kind?: 'item'; label: string; onSelect: () => void; stays?: true; ask?: MenuAsk; shortcut?: string; disabled?: boolean; checked?: boolean; lead?: ReactNode }
  | { kind: 'colors'; label: string; value: Accent; onPick: (accent: Accent) => void }
  | { kind: 'icons'; label: string; value: IconName; accent: Accent; onPick: (icon: ChatIcon) => void }
  | { kind: 'more'; label: string; items: readonly MenuEntry[] }
  | { kind: 'separator' }
  | { kind: 'label'; text: string }
  | { kind: 'note'; text: string };

function Colors({ label, value, onPick }: { label: string; value: Accent; onPick: (accent: Accent) => void }) {
  return (
    <DropdownMenu.RadioGroup className={styles.colors} aria-label={label} value={value} onValueChange={next => { if (isAccent(next)) onPick(next); }}>
      {ACCENTS.map(a => <DropdownMenu.RadioItem key={a} value={a} data-accent={a} className={styles.color} aria-label={ACCENT_NAMES[a]} title={ACCENT_NAMES[a]} onSelect={event => event.preventDefault()}><i /></DropdownMenu.RadioItem>)}
    </DropdownMenu.RadioGroup>
  );
}

function Icons({ label, value, accent, onPick }: { label: string; value: IconName; accent: Accent; onPick: (icon: ChatIcon) => void }) {
  return (
    <DropdownMenu.RadioGroup className={styles.icons} data-accent={accent} aria-label={label} value={value} onValueChange={next => { if (isChatIcon(next)) onPick(next); }}>
      {CHAT_ICONS.map(({ name, title }) => <DropdownMenu.RadioItem key={name} value={name} className={styles.icon} aria-label={title} title={title} onSelect={event => event.preventDefault()}><Icon name={name} size={18} /></DropdownMenu.RadioItem>)}
    </DropdownMenu.RadioGroup>
  );
}

type MenuProps = { trigger: ReactNode; items: readonly MenuEntry[]; open?: boolean; onOpenChange?: (open: boolean) => void; align?: 'start' | 'end' };

const spread = (entry: MenuEntry): readonly MenuEntry[] => (entry.kind === 'more' ? entry.items : [entry]);

export function Menu(props: MenuProps) {
  return usePhone() ? <MenuSheet {...props} /> : <Dropdown {...props} items={props.items.flatMap(spread)} />;
}

function Dropdown({ trigger, items, open, onOpenChange, align = 'end' }: MenuProps) {
  return (
    <DropdownMenu.Root open={open} onOpenChange={onOpenChange} modal={false}>
      <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className={styles.menu} align={align} sideOffset={6} collisionPadding={8}>
          {items.map((entry, i) => {
            if (entry.kind === 'more') return null;
            if (entry.kind === 'separator') return <DropdownMenu.Separator key={i} className={styles.sep} />;
            if (entry.kind === 'colors') return <Colors key={i} {...entry} />;
            if (entry.kind === 'icons') return <Icons key={i} {...entry} />;
            if (entry.kind === 'label') return <DropdownMenu.Label key={i} className={styles.label}>{entry.text}</DropdownMenu.Label>;
            if (entry.kind === 'note') return <p key={i} className={styles.note}>{entry.text}</p>;
            return (
              <DropdownMenu.Item key={i} className={styles.item} onSelect={event => { if (entry.stays) event.preventDefault(); entry.onSelect(); }} disabled={entry.disabled} data-checked={entry.checked}>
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
