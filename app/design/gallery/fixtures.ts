import type { ComponentProps } from 'react';
import type { Mark } from '../Mark.tsx';

type MarkKind = ComponentProps<typeof Mark>['kind'];
type Row = { title: string; mark?: MarkKind; meta?: string };

export const chats: Row[] = [
  { title: 'Why did dials drop on Tuesday?', mark: 'needs', meta: '2m' },
  { title: 'Draft the weekly update', mark: 'work' },
  { title: 'Fix the flaky login test', mark: 'done', meta: '3h' },
  { title: 'Book a room for Thursday', meta: 'Mon' },
];

export const jobs: Row[] = [
  { title: 'Watch deploy alerts', mark: 'watch', meta: 'every 5m' },
  { title: 'Morning digest', mark: 'sched', meta: '08:30' },
];

export const kagelets: Row[] = [
  { title: 'Release notes', mark: 'sched', meta: 'Fri' },
  { title: 'Support inbox', mark: 'watch', meta: 'live' },
  { title: 'Cost watch', mark: 'failed', meta: '1h' },
];

export const steps = [
  { text: 'Read kage logs --since 2h', took: '4s' },
  { text: 'Read the carrier webhook log', took: '6s' },
  { text: 'Read the dialer log', took: '3s' },
  { text: 'Read the SIP error log', took: '5s' },
  { text: 'Counted failed calls by carrier', took: '11s' },
  { text: 'Counted failures by minute', took: '9s' },
];

export const failures = [2, 1, 38, 41, 40, 37, 43, 39, 42, 36, 40, 41, 38, 44, 37, 39, 42, 40, 36, 38, 41, 43, 39, 40, 37, 42, 38, 41, 39, 40, 43, 37, 3, 2, 1, 2];

export const query = `select carrier, count(*) filter (where status = 'failed')
from calls where started_at >= '2026-11-24 14:00'
group by carrier;`;

export const wrongNumbers = [
  ['+1 555 010 0147', 'not in service'],
  ['+1 555 010 0182', 'not in service'],
  ['+1 555 010 0119', 'too short'],
  ['+1 555 010 0163', 'landline, no voice'],
  ['+1 555 010 0105', 'not in service'],
  ['+1 555 010 0191', 'too short'],
];

export const longTitle = 'Find out why the dialer dropped about thirty percent of Tuesday afternoon calls across every carrier, compare it with the last four Tuesdays, and draft a short note for the team that says what we change before next week';

const paragraph = 'The drop came from one carrier. From 14:10 to 16:40, 1,204 calls failed before they rang, and every other carrier stayed normal through the same window. The failures stopped the minute that carrier recovered, so this was not our code, and the retry ladder did what it should.';

export const longReply = Array.from({ length: 100 }, (_, i) => `${i + 1}. ${paragraph}`);

export const wideCode = `kage  2026-11-24T14:10:03Z  dial.failed  carrier=northwind  sip=503  reason="service unavailable"  attempt=1  line=88412  campaign=tuesday-retry  region=us-east  latency_ms=4112  retry_in=30s`;

export const manyChats: Row[] = Array.from({ length: 500 }, (_, i) => ({
  title: `Chat ${i + 1}: follow up on ticket ${4100 + i}`,
  mark: i % 7 === 0 ? 'done' : 'idle',
  meta: `${(i % 23) + 1}d`,
}));
