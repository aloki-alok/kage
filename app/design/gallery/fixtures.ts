type Row = { title: string; meta: string };

export const longTitle = 'Find out why the dialer dropped about thirty percent of Tuesday afternoon calls across every carrier, compare it with the last four Tuesdays, and draft a short note for the team that says what we change before next week';

export const manyChats: Row[] = Array.from({ length: 500 }, (_, i) => ({
  title: `Chat ${i + 1}: follow up on ticket ${4100 + i}`,
  meta: `${(i % 23) + 1}d`,
}));

export const title60 = 'Check why the nightly invoice export skipped three customers';

export type RowKind = 'chat' | 'slack' | 'github' | 'check' | 'schedule';

export type ListFixture = { id: string; kind: RowKind; title: string; time: string; place: string; unread?: boolean; needs?: boolean; working?: boolean };

export const recentRows: ListFixture[] = [
  { id: 'r1', kind: 'slack', title: 'Refund for order 88213 came back twice', time: '2m', place: 'In #support', unread: true },
  { id: 'r2', kind: 'github', title: 'Fix flaky retry test in billing', time: '14m', place: 'Pull request in acme/billing', working: true },
  { id: 'r3', kind: 'chat', title: title60, time: '1h', place: 'Chat on this Mac' },
  { id: 'r4', kind: 'check', title: 'Uptime check for the status page', time: '1h', place: 'Runs every hour' },
  { id: 'r5', kind: 'schedule', title: 'Morning digest of open incidents', time: '9:00', place: 'Runs every weekday at 9:00' },
  { id: 'r6', kind: 'slack', title: 'Can someone look at the staging deploy?', time: 'Tue', place: 'In #eng-platform', needs: true },
  { id: 'r7', kind: 'chat', title: 'Draft the Q1 hiring plan from the notes', time: 'Mon', place: 'Chat on this Mac' },
];

const KINDS: RowKind[] = ['chat', 'slack', 'github', 'check', 'schedule'];
const PLACES: Record<RowKind, string> = { chat: 'Chat on this Mac', slack: 'In #support', github: 'Pull request in acme/web', check: 'Runs every hour', schedule: 'Runs every day at 6:00' };

export const manyRows: ListFixture[] = Array.from({ length: 200 }, (_, i) => {
  const kind = KINDS[i % KINDS.length]!;
  return { id: `m${i}`, kind, title: i % 17 === 3 ? title60 : `Follow up on ticket ${4100 + i}`, time: `${(i % 23) + 1}d`, place: PLACES[kind], ...(i % 9 === 0 && { unread: true }) };
});

export const runSteps = [
  { id: 's1', title: 'Read logs/dialer-2026-12-15.log', output: '14:02:11 carrier=twilio status=503 retry=0\n14:02:12 carrier=twilio status=503 retry=1\n14:02:14 carrier=twilio status=200' },
  { id: 's2', title: 'Searched the code for "retryBudget"', output: 'src/dialer/retry.ts:41  const retryBudget = 1\nsrc/dialer/retry.ts:88  if (attempt > retryBudget) return drop(call)' },
  { id: 's3', title: 'Read the carrier status page', output: 'Degraded performance, 13:50 to 15:10 UTC, US East.' },
];

export const longRun = Array.from({ length: 9 }, (_, i) => ({ id: `l${i + 1}`, title: `Ran npm test -- billing/${['retry', 'invoice', 'export', 'tax', 'refund', 'ledger', 'webhook', 'customer', 'report'][i]}.test.ts`, output: i === 8 ? 'not ok 3 - export skips customers with a null region\n  expected: 3 rows\n  actual: 0 rows' : `ok ${i + 1} tests passed`, failed: i === 8 }));
