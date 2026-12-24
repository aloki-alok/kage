import { findSecret } from './outbound.ts'

export const STEPS = { place: 'Putting Kage in place', start: 'Starting Kage', open: 'Opening Kage' } as const

export const STUCK = {
  move: 'Move Kage to your Applications folder, then open it again.',
  full: 'This computer is out of disk space. Free some space, then press Try again.',
  copy: 'Kage could not be put in place. Press Try again.',
  incomplete: 'This copy of Kage is incomplete. Download it again.',
  service: 'Kage could not be set to run on this computer. Press Try again.',
  silent: 'Kage did not start. Press Try again.',
  unknown: 'Kage could not open. Press Try again.',
} as const

export class Stuck extends Error {}

export const fullDisk = (said: string) => /ENOSPC|no space left|disk quota|EDQUOT/i.test(said)

export function readOnlyPlace(path: string, writable: (dir: string) => boolean): boolean {
  if (path.includes('/AppTranslocation/')) return true
  const volume = /^\/Volumes\/[^/]+/.exec(path)?.[0]
  return volume !== undefined && !writable(volume)
}

export type ServiceFile = { text: string; hub: string | undefined; node: string | undefined }

export function serviceFile(text: string): ServiceFile {
  const [, node, hub] = /(?:<string>|")([^<"\n]+)(?:<\/string><string>|" ")([^<"\n]+\/hub\.ts)(?:<\/string>|")/.exec(text) ?? []
  const plain = (p: string | undefined) => p?.replaceAll('%%', '%')
  return { text, hub: plain(hub), node: plain(node) }
}

const SECRET_LINE = /xox[a-z]-|sk-ant-|bearer |(?:token|secret|password|key)["']?\s*[=:]/i

export function details(d: { app: string; core: string; said: string; cause: string; log: string }): string {
  const safe = (text: string) => text.split('\n').filter(line => line.trim() && !SECRET_LINE.test(line) && !findSecret(line))
  return [`Kage app ${d.app}, installed core ${d.core}`, d.said, ...safe(d.cause).slice(-10), 'Last lines of the log:', ...safe(d.log).slice(-30)].join('\n')
}
