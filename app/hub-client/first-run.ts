import { connectConnector } from './connectors.ts';
import { e164, saveSetting } from './settings.ts';
import type { Wrote } from './write.ts';

export type FirstRunProfile = { name: string; channel: 'app' | 'slack'; phone?: string; notifications: boolean };
export type FirstRunResult = Wrote;

const done: FirstRunResult = { ok: true };

export const firstRun = {
  save: async (profile: FirstRunProfile, preview: boolean): Promise<FirstRunResult> => {
    if (preview) return done;
    const got = await saveSetting({ kageName: profile.name, channel: profile.channel, ...(profile.phone && { phone: e164(profile.phone) }), notifications: profile.notifications });
    return got.ok ? done : got;
  },
  connect: async (connector: string, preview: boolean): Promise<FirstRunResult> => {
    if (preview) return done;
    if (connector === 'google') return { ok: false, why: 'Google is coming soon.' };
    const got = await connectConnector(connector);
    if (got.ok && !window.open(got.url, '_blank', 'noopener')) return { ok: false, why: `Your browser blocked the sign-in popup. Open this link yourself: ${got.url}` };
    return got.ok ? done : got;
  },
};
