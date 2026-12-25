import { createContext, useContext, useRef, type ReactNode, type RefObject } from 'react';
import { Dialog as RadixDialog, Popover as RadixPopover } from 'radix-ui';
import { BottomSheet } from './BottomSheet.tsx';
import { usePhone } from './phone.ts';
import styles from './Popover.module.css';

type PopoverProps = { label: string; align?: 'start' | 'end'; above: RefObject<HTMLElement | null>; trigger: ReactNode; children: ReactNode };

const InSheet = createContext(false);

export function Popover(props: PopoverProps) {
  if (!usePhone()) return <Floating {...props} />;
  return (
    <BottomSheet trigger={props.trigger} title={props.label}>
      <InSheet.Provider value={true}>{props.children}</InSheet.Provider>
    </BottomSheet>
  );
}

function Floating({ label, above, trigger, align = 'end', children }: PopoverProps) {
  const byKeys = useRef(false);
  return (
    <RadixPopover.Root>
      <RadixPopover.Anchor virtualRef={above} />
      <RadixPopover.Trigger asChild onClickCapture={event => { byKeys.current = event.detail === 0; }}>{trigger}</RadixPopover.Trigger>
      <RadixPopover.Portal>
        <RadixPopover.Content className={styles.panel} aria-label={label} side="top" align={align} sideOffset={8} collisionPadding={12} data-over-dialogs onOpenAutoFocus={event => { if (!byKeys.current) event.preventDefault(); }}>
          {children}
        </RadixPopover.Content>
      </RadixPopover.Portal>
    </RadixPopover.Root>
  );
}

export function ClosesPopover({ children }: { children: ReactNode }) {
  const Close = useContext(InSheet) ? RadixDialog.Close : RadixPopover.Close;
  return <Close asChild>{children}</Close>;
}
