import type { SideRow } from '../../hub-client/sidebar.ts';

const MIN = 60_000;
const ask = (n: number, minutes: number, place: string, title: string, rest: Partial<SideRow>): SideRow => ({ kind: 'needs', key: `C0TEST${n}:1700000000.000${n}00`, title, mark: 'needs', meta: '', place, connector: 'slack', at: Date.now() - minutes * MIN, ...rest });

export const asks: SideRow[] = [
  ask(1, 540, '#payments', 'Turn on the refund fix for customers?', {
    brief: { about: 'When a customer cancels an order, their money should come back the same day.', now: 'Some refunds were sent twice. The fix is tested, and customers do not have it yet.', pick: 'Turn it on now. Each day of waiting costs about 3 double refunds.' },
    options: ['Turn it on', 'Not yet'],
  }),
  ask(2, 300, '#website', 'Remove the old price from the pricing page?', {
    brief: { about: 'The pricing page is what new customers read before they sign up.', now: 'It still shows last year’s price under the new one. Two people asked about it today.', pick: 'Remove it. Nothing else on the page changes, and it can be put back in a minute.' },
    options: ['Remove it', 'Leave it'],
  }),
  ask(3, 90, 'Direct message with Alexandria Montgomery-Okonkwo', 'Send Alexandria the demo dates?', {
    brief: { about: 'Alexandria wants to see the product with their team before they decide on the yearly plan. '.repeat(2).trim(), now: 'They asked for two dates. Tuesday at 11:00 and Thursday at 16:00 are free in your calendar, and both leave time to prepare.', pick: 'Send both dates. If you wait past today, their team is away until the 12th.' },
    options: ['Send both dates', 'Only Tuesday', 'Only Thursday'],
  }),
  ask(4, 30, '#ops', 'Which day works for the server move?', {}),
  ask(5, 12, '#hiring', 'Move the interview to Friday?', { options: ['Yes, Friday', 'Keep Wednesday'] }),
];
