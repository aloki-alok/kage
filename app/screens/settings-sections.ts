export const SECTIONS = [
  { id: 'you', label: 'General', icon: 'people' },
  { id: 'kage', label: 'Kage', icon: 'gear' },
  { id: 'alerts', label: 'Alerts', icon: 'bell' },
  { id: 'voice', label: 'Voice', icon: 'mic' },
  { id: 'phone', label: 'Phone', icon: 'phone' },
  { id: 'privacy', label: 'Privacy', icon: 'shield' },
  { id: 'connectors', label: 'Connectors', icon: 'plug' },
] as const;

export type Section = (typeof SECTIONS)[number]['id'];
export type SettingsPlace = { at: 'settings'; section: Section };

const MOVED: ReadonlyMap<unknown, Section> = new Map([['work', 'kage'], ['look', 'you']]);

export function settingsPlace(saved: Record<string, unknown>): SettingsPlace | undefined {
  if (saved.at === 'connectors') return { at: 'settings', section: 'connectors' };
  const section = MOVED.get(saved.section) ?? SECTIONS.find(s => s.id === saved.section)?.id;
  return saved.at === 'settings' && section ? { at: 'settings', section } : undefined;
}
