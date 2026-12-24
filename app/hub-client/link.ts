import type { Health } from './health.ts';

export type Link = { kind: 'offline' | 'unreachable' | 'stopped' | 'signed-out' | 'broken'; title: string; line: string; brief: string };

const LINKS: Record<Link['kind'], Link> = {
  offline: { kind: 'offline', title: 'You’re offline', line: 'Kage comes back by itself when your phone has internet.', brief: 'Your chats are still here.' },
  unreachable: { kind: 'unreachable', title: 'Can’t reach your computer', line: 'Check that it is awake, and that Tailscale is on here and there.', brief: 'Is it awake?' },
  stopped: { kind: 'stopped', title: 'Kage is not running', line: 'Open Kage on your computer. Your chats are saved.', brief: 'Open it on your computer.' },
  'signed-out': { kind: 'signed-out', title: 'This phone is signed out', line: 'Add it again in Kage on your computer.', brief: 'Add it again.' },
  broken: { kind: 'broken', title: 'Kage has a problem', line: 'It keeps trying. If this stays, check Kage on your computer.', brief: 'Trying again.' },
};

export function phoneLink(health: Health | undefined, online: boolean): Link | undefined {
  if (!online) return LINKS.offline;
  switch (health?.kind) {
    case undefined: case 'ready': return undefined;
    case 'closed': return LINKS.unreachable;
    case 'stopped': case 'hub-down': return LINKS.stopped;
    case 'signed-out': return LINKS['signed-out'];
    case 'failed': return LINKS.broken;
  }
}
