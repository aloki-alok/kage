import { scrub } from './issue-report.ts'
import { findSecret } from './outbound.ts'
import { errorCode } from './telemetry.ts'

export const STEPS = { place: 'Putting Kage in place', start: 'Starting Kage', open: 'Opening Kage' } as const

const USE_THIS_APP = 'Use this app runs Kage from this app. Your settings and chats stay.'

export const STUCK = {
  move: 'Move Kage to your Applications folder, then open it again.',
  full: 'This computer is out of disk space. Free some space, then press Try again.',
  copy: 'Kage could not be put in place. Press Try again.',
  incomplete: 'This copy of Kage is incomplete. Download it again.',
  service: 'Kage could not be set to run on this computer. Press Try again.',
  silent: 'Kage did not start. Press Try again.',
  unknown: 'Kage could not open. Press Try again.',
  already: `Kage is already set up on this computer.\n${USE_THIS_APP}`,
  missing: `Kage was set up from a folder that is missing, on an unplugged disk or deleted.\n${USE_THIS_APP}`,
  checkout: 'Kage is set up from a folder on this computer and is not running. Start it from that folder, then press Try again.',
  elsewhere: 'Another Kage is set up on this computer and is not running. Start it where you set it up, then press Try again.',
  other: 'A Kage that this app did not start is running and does not answer. Stop it where you started it, then press Try again.',
  hung: 'Kage is running but does not answer, even after a restart. Restart this computer, then open Kage again.',
  newest: 'Get the newest Kage app.',
} as const

export const CHOICE: readonly string[] = [STUCK.already, STUCK.missing]
export const brokenSettings = (dir: string) => `Kage cannot read its settings in ${dir}. Fix config.json or secrets.json there, then press Try again.`
export const unreadableService = (path: string) => `Kage cannot read the service file ${path}. Make that file readable or remove it, then press Try again.`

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

export const older = (app: string, installed: string | undefined) => installed !== undefined && app.localeCompare(installed, 'en', { numeric: true }) < 0

export function reasonFrom(stderr: string): string {
  if (/^\s+at |^Node\.js v\d/m.test(stderr)) return STUCK.unknown
  const last = stderr.trim().split('\n').at(-1)?.trim()
  return last && !/^\w*Error\b/.test(last) ? last : STUCK.unknown
}

const SECRET_LINE = /xox[a-z]-|sk-ant-|bearer |(?:token|secret|password|key)["']?\s*[=:]/i
const LOG_LINE = /^(?:(\d{4}-\d\d-\d\dT[\d:.]+Z) (?:\[kage\] |hub\.ts: )?)?(.*)$/
const LOG_WORDS = /\bhub start \d+|\bERR_[A-Z_]+|\bE(?:ACCES|ADDRINUSE|CONNREFUSED|MFILE|NOENT|NOSPC|PERM|PIPE|ROFS|TIMEDOUT)\b|\b(?:Range|Reference|Syntax|Type)?Error\b|\bsrc\/[\w/-]+\.ts:\d+/g

function logWords(line: string): string[] {
  const [, at, rest = ''] = LOG_LINE.exec(line) ?? []
  const words = [errorCode(rest), ...rest.match(LOG_WORDS) ?? []].filter(Boolean)
  return words.length ? [[at, ...words].filter(Boolean).join(' ')] : []
}

const masked = (line: string) => scrub(line.replace(/\?[^\s"']*=[^\s"']*/g, '?[query]').replace(/\d{7,}/g, '[number]'), [])
const causes = (text: string) => text.split('\n').filter(line => line.trim() && !SECRET_LINE.test(line) && !findSecret(line)).map(masked)

export function details(d: { app: string; core: string; said: string; cause: string; log: string }): string {
  return [`Kage app ${d.app}, installed core ${d.core}`, masked(d.said), ...causes(d.cause).slice(-10), 'Last events in the log:', ...d.log.split('\n').flatMap(logWords).slice(-30)].join('\n')
}
