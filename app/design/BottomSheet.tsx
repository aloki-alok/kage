import { useState, type ReactNode } from 'react';
import { Dialog } from 'radix-ui';
import { Icon } from './Icon.tsx';
import { useDialogManners } from './dialog-manners.ts';
import { useSheetMotion } from './useSheetMotion.ts';
import styles from './BottomSheet.module.css';

export type BottomSheetProps = {
  open?: boolean | undefined; onOpenChange?: ((open: boolean) => void) | undefined; trigger?: ReactNode; title: string; description?: string | undefined;
  hideTitle?: boolean; tall?: boolean; bare?: boolean; footer?: ReactNode; children?: ReactNode;
};

export function BottomSheet({ open, onOpenChange, trigger, title, description, hideTitle = false, tall = false, bare = false, footer, children }: BottomSheetProps) {
  const [own, setOwn] = useState(false);
  const wanted = open ?? own;
  const change = (next: boolean) => { setOwn(next); onOpenChange?.(next); };
  const { present, setSheet, scrim, close } = useSheetMotion(wanted, change);
  const manners = useDialogManners();
  return (
    <Dialog.Root open={present} onOpenChange={next => { if (next) change(true); else close(); }}>
      {trigger && <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>}
      <Dialog.Portal>
        <Dialog.Overlay ref={scrim} className={styles.scrim} />
        <Dialog.Content
          ref={setSheet} className={styles.sheet} data-tall={tall || undefined} {...manners} {...(!description && { 'aria-describedby': undefined })}
          onOpenAutoFocus={event => { manners.onOpenAutoFocus(); event.preventDefault(); if (event.target instanceof HTMLElement && !event.target.contains(document.activeElement)) event.target.focus(); }}
        >
          <header className={styles.head} data-grab data-bare={bare || undefined}>
            <span className={styles.grabber} aria-hidden="true" />
            <Dialog.Title className={hideTitle ? styles.hidden : styles.title}>{title}</Dialog.Title>
            {description && <Dialog.Description className={styles.description}>{description}</Dialog.Description>}
            {!bare && <Dialog.Close className={styles.close} aria-label="Close"><Icon name="close" size={16} /></Dialog.Close>}
          </header>
          {children && <div className={styles.body}>{children}</div>}
          {footer && <footer className={styles.foot}>{footer}</footer>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
