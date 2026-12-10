import { OwnerAvatar } from './Avatar.tsx';
import { Glyph } from './Glyph.tsx';
import { Menu } from './Menu.tsx';
import styles from './Profile.module.css';

type ProfileProps = { name: string; showConnectors: boolean; connectorsOpen: boolean; onConnectors: () => void; settingsOpen: boolean; onSettings: () => void };

export function ProfileFooter({ name, showConnectors, connectorsOpen, onConnectors, settingsOpen, onSettings }: ProfileProps) {
  const items = [
    { label: 'Settings', onSelect: onSettings, checked: settingsOpen },
    ...(showConnectors ? [{ label: 'Connectors', onSelect: onConnectors, checked: connectorsOpen }] : []),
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
