export const SECTIONS = [
  { id: 'you', label: 'You', icon: 'people' },
  { id: 'kage', label: 'Kage', icon: 'gear' },
  { id: 'work', label: 'Work', icon: 'work' },
  { id: 'alerts', label: 'Alerts', icon: 'needs' },
  { id: 'voice', label: 'Voice', icon: 'mic' },
  { id: 'phone', label: 'Phone', icon: 'phone' },
  { id: 'look', label: 'Look', icon: 'palette' },
] as const;

export type Section = (typeof SECTIONS)[number]['id'];

export const isSection = (value: unknown): value is Section => SECTIONS.some(s => s.id === value);
