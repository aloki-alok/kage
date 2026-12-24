import type { ReactNode } from 'react';
import { Dialog as RadixDialog } from 'radix-ui';
import { Icon } from './Icon.tsx';
import { useDialogManners } from './dialog-manners.ts';
import { BottomSheet } from './BottomSheet.tsx';
import { usePhone } from './phone.ts';
import styles from './Dialog.module.css';

type DialogProps = { open?: boolean; onOpenChange?: (open: boolean) => void; trigger?: ReactNode; title: string; description?: string; footer?: ReactNode; children?: ReactNode; side?: 'center' | 'right'; modal?: boolean };

export function Dialog(props: DialogProps) {
  return usePhone() ? <BottomSheet {...props} /> : <DeskDialog {...props} />;
}

function DeskDialog({ open, onOpenChange, trigger, title, description, footer, children, side = 'center', modal = true }: DialogProps) {
  const manners = useDialogManners();
  return (
    <RadixDialog.Root {...(open !== undefined && { open })} onOpenChange={onOpenChange} modal={modal}>
      {trigger && <RadixDialog.Trigger asChild>{trigger}</RadixDialog.Trigger>}
      <RadixDialog.Portal>
        <RadixDialog.Overlay className={styles.scrim} />
        <RadixDialog.Content className={styles.content} data-side={side} {...manners} {...(!description && { 'aria-describedby': undefined })}>
          <header className={styles.head}>
            <RadixDialog.Title className={styles.title}>{title}</RadixDialog.Title>
            {description && <RadixDialog.Description className={styles.description}>{description}</RadixDialog.Description>}
          </header>
          {children && <div className={styles.body}>{children}</div>}
          {footer && <footer className={styles.foot}>{footer}</footer>}
          <RadixDialog.Close className={styles.close} aria-label="Close"><Icon name="close" size={16} /></RadixDialog.Close>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

export function Sheet(props: Omit<DialogProps, 'side'>) {
  return <Dialog {...props} side="right" />;
}
