import { existsSync, realpathSync } from 'node:fs'
import { dirname } from 'node:path'
import { openReadOnly } from '../runtime/sqlite.ts'
import { placeFor } from '../core/conversations.ts'
import { tilde } from '../core/config.ts'
import { envFilePath, hasSettings, hubFiles, readSettings } from '../runtime/config-files.ts'
import { askSocket } from '../runtime/hub-client.ts'
import { readOwnerKey } from '../runtime/owner-key.ts'
import { errVoice } from './voice.ts'

export const notRunning = (): never => { console.error(errVoice.says("I'm not running. Start me with kage start.")); process.exit(3) }
const blockedHere = (): never => { console.error(errVoice.says("this shell may not connect to me. If a sandbox blocks it, run the same command again outside the sandbox.")); process.exit(4) }
type Gone = Error & { unsent?: boolean; blocked?: boolean }
export const gone = (e: Gone): never => e.blocked ? blockedHere() : notRunning()
export const unlessBlocked = (e: Gone): undefined => { if (e.blocked) blockedHere() }
export const unlessDead = (e: Gone) => e.unsent ? gone(e) : e.message
export const NO_ANSWER = 'the hub gave no answer'
export const refusal = (refused?: string) => refused === undefined ? `Not done: ${NO_ANSWER}.` : `Refused: ${refused}.`
export const ENV_FILE = envFilePath()
export const DIR = dirname(ENV_FILE)
export const { db: DB, sock: SOCK, log: HUB_LOG } = hubFiles(DIR)
export const needHub = (...also: string[]) => { if (![SOCK, ...also].every(f => existsSync(f))) notRunning() }
export const settingsExist = () => hasSettings(ENV_FILE)
export const settings = (): ReturnType<typeof readSettings> => { try { return readSettings(ENV_FILE) } catch { return { config: { version: 1 }, secrets: {}, failed: () => [] } } }
export const settingsProblem = () => { if (!settingsExist()) return undefined; try { readSettings(ENV_FILE); return undefined } catch (e) { return (e as Error).message } }
export const CWD = tilde(settings().config.harness?.cwd || process.env.KAGE_CWD || process.env.HOME!, process.env.HOME!)
const whereItIs = (folder: string) => { try { return realpathSync(folder) } catch { return folder } }
export const TRANSCRIPTS = `${process.env.HOME}/.claude/projects/${whereItIs(CWD).replace(/[^A-Za-z0-9]/g, '-')}`

export function placeNamer(): (key: string) => string {
  try {
    const db = openReadOnly(DB)
    const names = new Map((db.prepare('select key, place from conversations').all() as { key: string; place: string }[]).map(r => [r.key, r.place]))
    db.close()
    return k => placeFor(k2 => names.get(k2), k)
  } catch {
    return k => k
  }
}

const READ_TOKEN = process.env.KAGE_READ_TOKEN
export const inTerminal = !process.env.KAGE_SESSION && !process.env.KAGE_THREAD
export const asOwner = (question: object) => ({ ...question, ownerKey: readOwnerKey(DIR), ...READ_TOKEN && { readToken: READ_TOKEN } })
export const askHub = <T>(question: object, timeoutMs = 5000) => askSocket<T>(SOCK, asOwner(question), timeoutMs)
