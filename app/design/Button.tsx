import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Spinner } from './Mark.tsx';
import styles from './Button.module.css';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: 'primary' | 'plain' | 'quiet' | 'inverse';
  size?: 'regular' | 'small';
  busy?: boolean;
};

export function Button({ tone = 'plain', size = 'regular', busy = false, disabled, children, className, ...rest }: ButtonProps) {
  return (
    <button type="button" {...rest} className={[styles.button, className].filter(Boolean).join(' ')} data-tone={tone} data-size={size} data-busy={busy || undefined} disabled={disabled || busy} aria-busy={busy || undefined}>
      {busy && <Spinner cell={2} />}
      {children}
    </button>
  );
}

export function IconButton({ label, pressed, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; pressed?: boolean; children: ReactNode }) {
  return (
    <button type="button" {...rest} className={styles.icon} aria-label={label} title={label} aria-pressed={pressed}>
      {children}
    </button>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className={styles.kbd}>{children}</kbd>;
}
