import { ChatCircle, CheckCircle, Clock, EnvelopeSimple, GitPullRequest, Hash, Lightning, Phone, ChatsCircle } from '@phosphor-icons/react';
import type { RowKind } from '../hub-client/one-list.ts';

const KINDS: Record<RowKind, { icon: typeof ChatCircle; name: string }> = {
  chat: { icon: ChatCircle, name: 'App chat' },
  slack: { icon: Hash, name: 'Slack thread' },
  github: { icon: GitPullRequest, name: 'GitHub' },
  mail: { icon: EnvelopeSimple, name: 'Email' },
  message: { icon: ChatsCircle, name: 'Message' },
  call: { icon: Phone, name: 'Call' },
  check: { icon: CheckCircle, name: 'Check' },
  schedule: { icon: Clock, name: 'Scheduled job' },
  automation: { icon: Lightning, name: 'Automation' },
};

export function kindIcon(kind: RowKind) {
  const { icon: Icon, name } = KINDS[kind];
  return { icon: <Icon size={18} />, name };
}
