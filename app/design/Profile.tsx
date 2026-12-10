import { OwnerAvatar } from './Avatar.tsx';
import { Glyph } from './Glyph.tsx';
import { Menu } from './Menu.tsx';
import styles from './Profile.module.css';

type ProfileProps = { name: string; showConnectors: boolean; onConnectors: () => void; onSettings: () => void };

export function ProfileFooter({ name, showConnectors, onConnectors, onSettings }: ProfileProps) {
  const items = [
    { label: 'Settings', onSelect: onSettings, lead: <Glyph name="gear" /> },
    ...(showConnectors ? [{ label: 'Connectors', onSelect: onConnectors, lead: <Glyph name="plug" /> }] : []),
  ];
  return (
    <Menu align="start" items={items} trigger={
      <button type="button" className={styles.profile} aria-haspopup="menu">
        <OwnerAvatar name={name} color="var(--text-2)" />
        <span className={styles.text}><b>{name}</b><span>Here</span></span>
        <Glyph name="updown" />
      </button>
    } />
  );
}
