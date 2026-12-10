import { logoFor } from '../design/logos.ts';
import type { AppCard } from '../../src/core/app-contract.ts';
import { AskCard } from '../design/AskCard.tsx';
import { Button } from '../design/Button.tsx';
import { Markdown } from '../design/Chat.tsx';
import { Inbox, InboxEmpty } from '../design/Inbox.tsx';
import type { GlyphName } from '../design/glyphs.ts';
import { inboxTabs, type OwnerAlert } from '../hub-client/alerts.ts';
import { ageLabel } from '../hub-client/sidebar.ts';
import { ApprovalCard } from './ApprovalCard.tsx';

export type InboxTab = 'needs' | 'activity' | 'setup';

const TABS: readonly { id: InboxTab; label: string }[] = [
  { id: 'needs', label: 'Needs you' },
  { id: 'activity', label: 'Activity' },
  { id: 'setup', label: 'Setup' },
];

const EMPTY: Record<InboxTab, string> = {
  needs: 'Nothing needs you. Approvals and questions show here.',
  activity: 'Nothing new. Results, updates and failures show here.',
  setup: 'Nothing to set up.',
};

const GLYPH: Record<OwnerAlert['kind'], GlyphName> = { decision: 'needs', question: 'needs', runner: 'failed', incident: 'failed', setup: 'plug', update: 'done', result: 'done' };
const SAID: Record<OwnerAlert['kind'], string> = { decision: 'Approve a step', question: 'Kage asked you', runner: 'Claude Code is not running', incident: 'Something failed', setup: 'Setup', update: 'Update', result: 'Done' };

type Handlers = {
  cards: readonly AppCard[];
  placeOf: (key: string) => string | undefined;
  onAnswered: (id: string) => void;
  onDecide: (id: string) => void;
  onSettings: () => void;
};

function Item({ alert, now, ...h }: { alert: OwnerAlert; now: number } & Handlers) {
  if (alert.kind === 'decision') {
    const card = h.cards.find(c => `card:${c.id}` === alert.id);
    return card ? <ApprovalCard card={card} place={h.placeOf(card.key)} onAnswered={h.onAnswered} /> : null;
  }
  const age = 'at' in alert ? ageLabel(alert.at, now) : alert.kind === 'question' ? alert.row.meta : undefined;
  const tag = alert.kind === 'question' && alert.row.sub ? `From ${alert.row.sub}` : SAID[alert.kind];
  const quiet = alert.kind !== 'question' && alert.kind !== 'runner' && alert.kind !== 'incident';
  switch (alert.kind) {
    case 'question':
      return <AskCard glyph={GLYPH.question} logo={logoFor(alert.row.connector ?? '')} tag={tag} age={age} question={alert.row.title} actions={<Button size="small" onClick={() => h.onDecide(alert.id)}>Decide</Button>} />;
    case 'runner':
      return <AskCard glyph={GLYPH.runner} tag={tag} age={age} question={alert.fix} why={alert.detail} actions={<Button size="small" onClick={h.onSettings}>Open settings</Button>} />;
    default:
      return <AskCard glyph={GLYPH[alert.kind]} quiet={quiet} tag={tag} age={age} question={alert.text.split('\n')[0] ?? ''}>{alert.text.includes('\n') ? <Markdown text={alert.text.split('\n').slice(1).join('\n')} /> : undefined}</AskCard>;
  }
}

type Props = Handlers & { alerts: readonly OwnerAlert[]; tab: InboxTab; onTab: (tab: InboxTab) => void };

export function InboxPane({ alerts, tab, onTab, ...h }: Props) {
  const grouped = inboxTabs(alerts);
  const now = Date.now();
  const tabs = TABS.map(t => ({ ...t, ...(t.id === 'needs' && { count: grouped.needs.length }) }));
  const shown = grouped[tab];
  return (
    <Inbox tabs={tabs} current={tab} onChange={onTab}>
      {shown.length ? shown.map(a => <Item key={a.id} alert={a} now={now} {...h} />) : <InboxEmpty>{EMPTY[tab]}</InboxEmpty>}
    </Inbox>
  );
}
