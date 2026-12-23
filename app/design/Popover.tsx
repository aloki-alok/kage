import { useRef, type ReactNode, type RefObject } from 'react';
import { Popover as RadixPopover } from 'radix-ui';
import styles from './Popover.module.css';

type PopoverProps = { label: string; above: RefObject<HTMLElement | null>; trigger: ReactNode; children: ReactNode };

export function Popover({ label, above, trigger, children }: PopoverProps) {
  const byKeys = useRef(false);
  return (
    <RadixPopover.Root>
      <RadixPopover.Anchor virtualRef={above} />
      <RadixPopover.Trigger asChild onClickCapture={event => { byKeys.current = event.detail === 0; }}>{trigger}</RadixPopover.Trigger>
      <RadixPopover.Portal>
        <RadixPopover.Content className={styles.panel} aria-label={label} side="top" align="end" sideOffset={8} collisionPadding={12} data-over-dialogs onOpenAutoFocus={event => { if (!byKeys.current) event.preventDefault(); }}>
          {children}
        </RadixPopover.Content>
      </RadixPopover.Portal>
    </RadixPopover.Root>
  );
}

export function ClosesPopover({ children }: { children: ReactNode }) {
  return <RadixPopover.Close asChild>{children}</RadixPopover.Close>;
}
