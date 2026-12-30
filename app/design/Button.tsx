import type { ButtonHTMLAttributes, KeyboardEvent, MouseEvent, ReactNode } from 'react';
import { ignoreRepeat, unlessBusy } from './guard.ts';
import { useOnce } from './useGuards.ts';
import styles from './Button.module.css';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: 'default' | 'secondary' | 'outline' | 'ghost' | 'destructive' | 'primary' | 'plain' | 'quiet' | 'inverse';
  size?: 'default' | 'sm' | 'icon' | 'regular' | 'small' | 'large';
  busy?: boolean;
};

function useActOnce({ onClick, onKeyDown }: Pick<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick' | 'onKeyDown'>) {
  const click = useOnce((event: MouseEvent<HTMLButtonElement>) => onClick?.(event));
  const key = ignoreRepeat((event: KeyboardEvent<HTMLButtonElement>) => onKeyDown?.(event));
  return { onClick: onClick ? click : undefined, onKeyDown: onKeyDown || onClick ? key : undefined };
}

export function Button({ tone = 'plain', size = 'regular', busy = false, disabled, children, className, onClick, onKeyDown, ...rest }: ButtonProps) {
  const guarded = useActOnce({ onClick, onKeyDown });
  return (
    <button type="button" {...rest} {...guarded} onClick={unlessBusy(busy, guarded.onClick)} className={[styles.button, className].filter(Boolean).join(' ')} data-tone={tone} data-size={size} data-busy={busy || undefined} disabled={disabled} aria-disabled={busy || undefined} aria-busy={busy || undefined}>
      {children}
    </button>
  );
}

export function IconButton({ label, pressed, small = false, tone, children, onClick, onKeyDown, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; pressed?: boolean; small?: boolean; tone?: 'destructive'; children: ReactNode }) {
  const guarded = useActOnce({ onClick, onKeyDown });
  return (
    <button type="button" {...rest} {...guarded} className={styles.icon} data-small={small || undefined} data-tone={tone} aria-label={label} title={label} aria-pressed={pressed}>
      {children}
    </button>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className={styles.kbd}>{children}</kbd>;
}
