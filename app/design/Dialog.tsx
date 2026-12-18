import type { ReactNode } from 'react';
import { Dialog as RadixDialog } from 'radix-ui';
import { X } from '@phosphor-icons/react';
import styles from './Dialog.module.css';

type DialogProps = { open?: boolean; onOpenChange?: (open: boolean) => void; trigger?: ReactNode; title: string; description?: string; footer?: ReactNode; children?: ReactNode; side?: 'center' | 'right'; modal?: boolean };

export function Dialog({ open, onOpenChange, trigger, title, description, footer, children, side = 'center', modal = true }: DialogProps) {
  return (
    <RadixDialog.Root {...(open !== undefined && { open })} onOpenChange={onOpenChange} modal={modal}>
      {trigger && <RadixDialog.Trigger asChild>{trigger}</RadixDialog.Trigger>}
      <RadixDialog.Portal>
        <RadixDialog.Overlay className={styles.scrim} />
        <RadixDialog.Content className={styles.content} data-side={side} {...(!description && { 'aria-describedby': undefined })}>
          <header className={styles.head}>
            <RadixDialog.Title className={styles.title}>{title}</RadixDialog.Title>
            {description && <RadixDialog.Description className={styles.description}>{description}</RadixDialog.Description>}
          </header>
          {children && <div className={styles.body}>{children}</div>}
          {footer && <footer className={styles.foot}>{footer}</footer>}
          <RadixDialog.Close className={styles.close} aria-label="Close"><X size={16} /></RadixDialog.Close>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

export function Sheet(props: Omit<DialogProps, 'side'>) {
  return <Dialog {...props} side="right" />;
}
