import { useRef, type CSSProperties } from 'react';
import { heightOf, useRoom } from './room.ts';
import { KageAvatar } from './Avatar.tsx';
import { Icon } from './Icon.tsx';
import type { IconName } from './icons.ts';
import styles from './TabBar.module.css';

export type TabItem<Id extends string> = { id: Id; label: string; icon: IconName | 'kage'; count?: number; countLabel?: string };

export function TabBar<Id extends string>({ tabs, current, onSelect }: { tabs: readonly TabItem<Id>[]; current: Id; onSelect: (id: Id) => void }) {
  const bar = useRef<HTMLElement>(null);
  useRoom(bar, '--tab-h', heightOf);
  return (
    <nav ref={bar} className={styles.room} aria-label="Tabs">
      <div className={styles.bar} style={{ '--n': tabs.length, '--at': Math.max(0, tabs.findIndex(tab => tab.id === current)) } as CSSProperties}>
        <i className={styles.lit} aria-hidden="true" />
      {tabs.map(tab => (
        <button key={tab.id} type="button" className={styles.tab} aria-current={tab.id === current ? 'page' : undefined} aria-label={tab.count ? `${tab.label}, ${tab.countLabel ?? tab.count}` : tab.label} onClick={() => onSelect(tab.id)}>
          <span className={styles.icon}>
            {tab.icon === 'kage' ? <KageAvatar size={24} radius={7} /> : <Icon name={tab.icon} size={24} />}
            {Boolean(tab.count) && <span className={styles.count}>{tab.count}</span>}
          </span>
          <span className={styles.label}>{tab.label}</span>
        </button>
      ))}
      </div>
    </nav>
  );
}
