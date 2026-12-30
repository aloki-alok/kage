const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const WEEKDAY = new Intl.DateTimeFormat('en-GB', { weekday: 'short' }), DAY_MONTH = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });

export const clockTime = (at: Date) => at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export function ageLabel(at: number, now: number): string {
  const ago = now - at;
  if (ago < MIN) return 'now';
  if (ago < HOUR) return `${Math.floor(ago / MIN)}m`;
  if (ago < DAY) return `${Math.floor(ago / HOUR)}h`;
  return (ago < 7 * DAY ? WEEKDAY : DAY_MONTH).format(at);
}

export function sinceLabel(at: number, now: number) {
  const age = ageLabel(at, now);
  return /^\d+[mh]$/.test(age) ? `${age} ago` : age === 'now' ? 'just now' : `on ${age}`;
}
