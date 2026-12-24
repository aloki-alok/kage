import { act, type ActResult } from './chat.ts';
import { connectConnector } from './connectors.ts';
import { saveSetting } from './settings.ts';
import type { Wrote } from './write.ts';

export type FirstRunProfile = { name?: string; channel?: 'app' | 'slack'; notifications?: boolean };
export type FirstRunResult = Wrote;

const done: FirstRunResult = { ok: true };

export const sources = [
  { id: 'slack', title: 'Slack', scope: 'Slack messages I wrote' },
  { id: 'github', title: 'GitHub', scope: 'GitHub issues and reviews assigned to me' },
  { id: 'google', title: 'Google', scope: 'Google mail I sent and meeting notes I own' },
];

export function reviewRequest(connected: string[], selected: string[], drafts: boolean) {
  const scope = sources.filter(s => connected.includes(s.id) && selected.includes(s.id)).map(s => s.scope);
  return [
    'Review my open work',
    'Use the open-work skill. Check only Kage memory and pending work' + (scope.length ? ', plus ' + scope.join(', ') : '') + '. Look back seven days.',
    'Show up to five unfinished commitments with sources here. Ask me what to keep, change or skip before saving anything.',
    drafts ? 'After I choose, you may prepare private drafts here.' : 'Ask before drafting.',
    'Do not send, publish, run fixes or change permissions.',
  ].join('\n');
}

export function savedChanges(initial: FirstRunProfile) {
  let kept = initial;
  return {
    patch: ({ name, channel, notifications }: FirstRunProfile): FirstRunProfile => ({
      ...(name && name !== kept.name && { name }),
      ...(channel && channel !== kept.channel && { channel }),
      ...(notifications !== undefined && notifications !== kept.notifications && { notifications }),
    }),
    saved(patch: FirstRunProfile) { kept = { ...kept, ...patch }; },
  };
}

export function afterSetup(welcome: 'preview' | 'review' | 'setup' | 'closed' | undefined, later: boolean): 'done' | 'resume' | 'forget' | 'ignore' {
  if (welcome && welcome !== 'setup') return 'ignore';
  if (!later) return 'done';
  return welcome ? 'forget' : 'resume';
}

export const offersFirstJob = (draft: string, files: number) => !draft && !files;

export const firstRun = {
  start: async (task: string, preview: boolean): Promise<ActResult> => {
    if (preview || !task.trim()) return done;
    const result = await act('start', { text: task.trim() });
    if (result.ok && !result.key) return { ok: false, why: 'No chat was returned. Check your chats before trying again.' };
    return result;
  },
  save: async (profile: FirstRunProfile, preview: boolean): Promise<FirstRunResult> => {
    const { name, ...rest } = profile;
    const patch = { ...rest, ...(name !== undefined && { kageName: name }) };
    if (preview || !Object.keys(patch).length) return done;
    const got = await saveSetting(patch);
    return got.ok ? done : got;
  },
  connect: async (connector: string, preview: boolean): Promise<FirstRunResult> => {
    if (preview) return done;
    if (connector === 'google') return { ok: false, why: 'Google is coming soon.' };
    const got = await connectConnector(connector);
    if (got.ok) window.open(got.url, '_blank', 'noopener');
    return got.ok ? done : got;
  },
};
