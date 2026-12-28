import { useContext, useEffect, useState, type ComponentProps, type ReactNode } from 'react';
import { Dialog as RadixDialog, Toast } from 'radix-ui';
import { Mark } from './Mark.tsx';
import { Button } from './Button.tsx';
import { useDialogManners } from './dialog-manners.ts';
import { SheetBack } from './sheet-back.ts';
import styles from './Overlays.module.css';

type ToastItem = { id: string; text: string; mark?: ComponentProps<typeof Mark>['kind']; action?: { label: string; onClick: () => void } };

export function Toasts({ items, onDismiss }: { items: ToastItem[]; onDismiss: (id: string) => void }) {
  return (
    <Toast.Provider swipeDirection="down" duration={5000}>
      {items.map(item => (
        <Toast.Root key={item.id} className={styles.toast} duration={item.action ? 6000 : 4000} onOpenChange={open => { if (!open) onDismiss(item.id); }}>
          {item.mark && <span className={styles.toastMark}><Mark kind={item.mark} /></span>}
          <Toast.Title className={styles.toastText}>{item.text}</Toast.Title>
          {item.action && (
            <Toast.Action asChild altText={item.action.label}>
              <Button size="small" tone="quiet" onClick={item.action.onClick}>{item.action.label}</Button>
            </Toast.Action>
          )}
        </Toast.Root>
      ))}
      <Toast.Viewport className={styles.viewport} />
    </Toast.Provider>
  );
}

export function Lightbox({ src, name, children }: { src: string; name: string; children: ReactNode }) {
  const manners = useDialogManners(), sheetBack = useContext(SheetBack);
  const [open, setOpen] = useState(false);
  useEffect(() => (open && sheetBack ? sheetBack(() => setOpen(false)) : undefined), [open, sheetBack]);
  return (
    <RadixDialog.Root open={open} onOpenChange={setOpen}>
      <RadixDialog.Trigger asChild>{children}</RadixDialog.Trigger>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className={`${styles.scrim} ${styles.deep}`} />
        <RadixDialog.Content className={styles.lightbox} {...manners} aria-describedby={undefined}>
          <div className={styles.lightboxBar}>
            <RadixDialog.Title className={styles.lightboxName}>{name}</RadixDialog.Title>
            <a className={styles.lightboxAction} href={src} download={name}>Save</a>
            <RadixDialog.Close className={styles.lightboxAction}>Close</RadixDialog.Close>
          </div>
          <RadixDialog.Close asChild>
            <button type="button" className={styles.lightboxPicture} aria-label={`Close ${name}`}><img src={src} alt={name} /></button>
          </RadixDialog.Close>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
