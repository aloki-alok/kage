import { useRef, type CSSProperties, type ReactNode } from 'react';
import { leftOf, useRoom } from './room.ts';
import { useDrawerFocus } from './useDrawerFocus.ts';
import { useDrawerSwipe } from './useDrawerSwipe.ts';
import { useEdgeDrag, type Edge } from './useEdgeDrag.ts';
import { SIDE_NARROWEST, SIDE_WIDEST } from './side-width.ts';
import { IconButton } from './Button.tsx';
import { Icon } from './Icon.tsx';
import { Tooltip } from './Tooltip.tsx';
import type { Accent } from './accent.ts';
import styles from './Frame.module.css';

export type { Edge } from './useEdgeDrag.ts';

type FrameProps = { arriving?: boolean; accent?: Accent | undefined; side?: ReactNode; children: ReactNode; sideOpen?: boolean; onSideClose?: () => void; edge?: Edge };

function EdgeHandle({ edge }: { edge: Edge }) {
  const drag = useEdgeDrag(edge);
  return (
    <Tooltip text={edge.label} side="right">
      <div
        className={styles.edge} role="separator" tabIndex={0} aria-orientation="vertical" aria-label={edge.label}
        aria-valuemin={SIDE_NARROWEST} aria-valuemax={SIDE_WIDEST} aria-valuenow={edge.side.collapsed ? 0 : edge.side.width}
        data-dragging={drag.dragging || undefined} data-resizing={drag.resizing || undefined} {...drag.handle}
      />
    </Tooltip>
  );
}

export function Frame({ side, children, sideOpen, onSideClose, edge, accent, arriving }: FrameProps) {
  const swipe = useDrawerSwipe(sideOpen ? onSideClose : undefined);
  const main = useRef<HTMLElement>(null);
  useDrawerFocus(Boolean(sideOpen), swipe.ref, main);
  useRoom(main, '--main-left', leftOf);
  const swiping = swipe.shift !== undefined;
  const style = edge && ({ '--side-w': `${edge.side.width}px` } as CSSProperties);
  return (
    <div className={styles.frame} style={style} data-alone={side === undefined || undefined} data-side={sideOpen === undefined ? undefined : sideOpen ? 'open' : 'closed'} data-collapsed={edge?.side.collapsed || undefined} data-arriving={arriving || undefined}>
      {side !== undefined && <div ref={swipe.ref} className={styles.side} data-dragging={swiping || undefined} style={swiping ? { transform: `translateX(${swipe.shift}px)` } : undefined}>{side}</div>}
      {edge && !arriving && <>
        <EdgeHandle edge={edge} />
        <div className={styles.toggle}>
          <IconButton label={edge.side.collapsed ? 'Show sidebar' : 'Hide sidebar'} onClick={() => edge.onChange({ ...edge.side, collapsed: !edge.side.collapsed }, true)}><Icon name="side" size={17} /></IconButton>
        </div>
      </>}
      {onSideClose && <button type="button" className={styles.backdrop} aria-label="Close the sidebar" tabIndex={-1} onClick={onSideClose} />}
      <main ref={main} className={styles.main} data-accent={accent}>{children}</main>
    </div>
  );
}
