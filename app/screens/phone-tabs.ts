import type { TabItem } from '../design/TabBar.tsx';
import type { Tab } from './phone-route.ts';

export const phoneTabs = (needs: number, name: string): TabItem<Tab>[] => [
  { id: 'kage', label: name, icon: 'kage' },
  { id: 'chats', label: 'Chats', icon: 'words' },
  { id: 'needs', label: 'Needs you', icon: 'needs', count: needs, countLabel: `${needs} waiting` },
  { id: 'settings', label: 'Settings', icon: 'gear' },
];
