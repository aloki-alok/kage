import type { ComponentProps, ReactNode } from 'react';
import { Dialog as RadixDialog, DropdownMenu, Toast } from 'radix-ui';
import { Mark } from './Mark.tsx';
import { Button, Kbd } from './Button.tsx';
import styles from './Overlays.module.css';

type MenuItem = { label: string; onSelect: () => void; shortcut?: string; disabled?: boolean };

export function Menu({ trigger, items, open }: { trigger: ReactNode; items: MenuItem[]; open?: boolean }) {
  return (
    <DropdownMenu.Root open={open} modal={false}>
      <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className={styles.menu} align="end" sideOffset={6} collisionPadding={8}>
          {items.map(item => (
            <DropdownMenu.Item key={item.label} className={styles.item} onSelect={item.onSelect} disabled={item.disabled}>
              <span>{item.label}</span>
              {item.shortcut && <Kbd>{item.shortcut}</Kbd>}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

type DialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children?: ReactNode;
  actions: ReactNode;
};

export function Dialog({ open, onOpenChange, title, description, children, actions }: DialogProps) {
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className={styles.scrim} />
        <RadixDialog.Content className={styles.dialog} {...(description ? {} : { 'aria-describedby': undefined })}>
          <RadixDialog.Title className={styles.dialogTitle}>{title}</RadixDialog.Title>
          {description && <RadixDialog.Description className={styles.dialogText}>{description}</RadixDialog.Description>}
          {children}
          <div className={styles.dialogActions}>{actions}</div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

type ToastItem = { id: string; text: string; mark?: ComponentProps<typeof Mark>['kind']; action?: { label: string; onClick: () => void } };

export function Toasts({ items, onDismiss }: { items: ToastItem[]; onDismiss: (id: string) => void }) {
  return (
    <Toast.Provider swipeDirection="up" duration={6000}>
      {items.map(item => (
        <Toast.Root key={item.id} className={styles.toast} onOpenChange={open => { if (!open) onDismiss(item.id); }}>
          {item.mark && <span className={styles.toastMark}><Mark kind={item.mark} /></span>}
          <Toast.Title className={styles.toastText}>{item.text}</Toast.Title>
          {item.action && (
            <Toast.Action asChild altText={item.action.label}>
              <Button size="small" tone="inverse" onClick={item.action.onClick}>{item.action.label}</Button>
            </Toast.Action>
          )}
        </Toast.Root>
      ))}
      <Toast.Viewport className={styles.viewport} />
    </Toast.Provider>
  );
}

export function Lightbox({ src, name, children }: { src: string; name: string; children: ReactNode }) {
  return (
    <RadixDialog.Root>
      <RadixDialog.Trigger asChild>{children}</RadixDialog.Trigger>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className={styles.scrim} />
        <RadixDialog.Content className={styles.lightbox} aria-describedby={undefined}>
          <RadixDialog.Close asChild>
            <button type="button" className={styles.lightboxClose} aria-label={`Close ${name}`}><img src={src} alt={name} /></button>
          </RadixDialog.Close>
          <RadixDialog.Title className={styles.lightboxName}>{name}</RadixDialog.Title>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
