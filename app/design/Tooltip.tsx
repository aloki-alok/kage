import type { ReactNode } from 'react';
import { Tooltip as RadixTooltip } from 'radix-ui';
import { onTouch } from './phone.ts';
import styles from './Tooltip.module.css';

export function TooltipProvider({ children }: { children: ReactNode }) {
  return <RadixTooltip.Provider delayDuration={500} skipDelayDuration={200}>{children}</RadixTooltip.Provider>;
}

export function Tooltip({ text, children, side = 'top', open }: { text: ReactNode; children: ReactNode; side?: 'top' | 'right' | 'bottom' | 'left'; open?: boolean }) {
  if (!text || onTouch()) return children;
  return (
    <RadixTooltip.Root {...(open !== undefined && { open })}>
      <RadixTooltip.Trigger asChild>{children}</RadixTooltip.Trigger>
      <RadixTooltip.Portal>
        <RadixTooltip.Content className={styles.tip} side={side} sideOffset={6} collisionPadding={8}>{text}</RadixTooltip.Content>
      </RadixTooltip.Portal>
    </RadixTooltip.Root>
  );
}
