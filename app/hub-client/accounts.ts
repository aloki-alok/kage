import type { ConnectorView } from './connectors.ts';

export type ReachEnd = 'done' | 'loading' | 'phone' | 'sheet' | 'connect' | 'link' | 'guide';
export type Reach = { id: 'phone' | 'slack' | 'whatsapp'; title: string; note: string; end: ReachEnd };

export const WHATSAPP_GUIDE = 'https://github.com/aloki-alok/kage/blob/main/docs/settings.md#set-up-whatsapp';

const isDone = (c: ConnectorView) => c.can !== 'link' && (c.state === 'on' || c.can === 'disconnect');

function endOf(list: ConnectorView[] | undefined, name: 'slack' | 'whatsapp'): ReachEnd {
  if (!list) return 'loading';
  const c = list.find(v => v.name === name);
  if (c && isDone(c)) return 'done';
  if (name === 'slack') return 'sheet';
  if (c?.can === 'connect' || c?.can === 'link') return c.can;
  return (c?.state ?? 'unset') === 'unset' ? 'guide' : 'sheet';
}

const WHATSAPP_NOTES: Partial<Record<ReachEnd, string>> = {
  done: 'It answers in the same chat.',
  loading: 'It answers in the same chat.',
  guide: 'Needs Docker and a terminal. WhatsApp may ban a number linked this way.',
};

export function reachRows(list: ConnectorView[] | undefined, phones: number): Reach[] {
  const whatsapp = endOf(list, 'whatsapp');
  return [
    { id: 'phone', title: 'Your phone', note: 'Chat, answer and talk from anywhere.', end: phones ? 'done' : 'phone' },
    { id: 'slack', title: 'Slack', note: 'It answers in the same thread.', end: endOf(list, 'slack') },
    { id: 'whatsapp', title: 'WhatsApp', note: WHATSAPP_NOTES[whatsapp] ?? 'WhatsApp may ban a number linked this way.', end: whatsapp },
  ];
}
