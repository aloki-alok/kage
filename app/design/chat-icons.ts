import type { IconName } from './icons.ts';

export const CHAT_ICONS = [
  { name: 'words', title: 'Chat' }, { name: 'dm', title: 'Message' }, { name: 'channel', title: 'Channel' }, { name: 'mail', title: 'Mail' },
  { name: 'call', title: 'Call' }, { name: 'sched', title: 'Clock' }, { name: 'watch', title: 'Watch' }, { name: 'bolt', title: 'Bolt' },
  { name: 'code', title: 'Code' }, { name: 'bug', title: 'Bug' }, { name: 'data', title: 'Database' }, { name: 'tool', title: 'Tools' },
  { name: 'rocket', title: 'Rocket' }, { name: 'chart', title: 'Chart' }, { name: 'money', title: 'Money' }, { name: 'cart', title: 'Shop' },
  { name: 'work', title: 'Work' }, { name: 'people', title: 'People' }, { name: 'book', title: 'Book' }, { name: 'idea', title: 'Idea' },
  { name: 'lab', title: 'Lab' }, { name: 'shield', title: 'Shield' }, { name: 'globe', title: 'Globe' }, { name: 'home', title: 'Home' },
  { name: 'plane', title: 'Travel' }, { name: 'cup', title: 'Coffee' }, { name: 'music', title: 'Music' }, { name: 'camera', title: 'Camera' },
  { name: 'game', title: 'Game' }, { name: 'flag', title: 'Flag' }, { name: 'star', title: 'Star' }, { name: 'heart', title: 'Heart' },
] as const satisfies readonly { name: IconName; title: string }[];

export type ChatIcon = (typeof CHAT_ICONS)[number]['name'];

export const isChatIcon = (name: string | undefined): name is ChatIcon => CHAT_ICONS.some(i => i.name === name);
