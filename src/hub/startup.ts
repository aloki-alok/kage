import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { log, logKey } from '../runtime/log.ts'
import { askSocket } from '../runtime/hub-client.ts'
import { hubLock } from '../runtime/hub-lock.ts'
import { noteExit } from '../runtime/hub-log.ts'
import { readSettings } from '../runtime/config-files.ts'
import { unknownNames } from '../core/config.ts'
import { clearUpdatedFrom, updatedNote } from '../runtime/auto-update.ts'
import { checkScopes } from '../runtime/slack-scopes.ts'
import { scopeDm } from '../core/slack-scopes.ts'
import { ownerLines, ownerNotice } from '../core/messages.ts'
import type { scheduler } from '../runtime/scheduler.ts'
import type { Store } from '../runtime/store.ts'

export function importCrons(dir: string, panes: number, schedules: Pick<ReturnType<typeof scheduler>, 'adopt'>, tell: (text: string) => void) {
  const CRONS = `${dir}/crons-import.json`
  if (existsSync(CRONS) && panes) log('crons-import.json waits: panes are still running, so their jobs are still alive')
  else if (existsSync(CRONS)) {
    try {
      const f = JSON.parse(readFileSync(CRONS, 'utf8'))
      const r = schedules.adopt(f.jobs, f.ranUntil)
      log(`adopted ${r.adopted.length} cron jobs from the panes${r.skipped.length ? `, skipped ${r.skipped.join(' ')}` : ''}`)
      renameSync(CRONS, `${CRONS}.imported`)
    } catch (e) {
      log('crons-import.json is unreadable, moved to .bad', e)
      renameSync(CRONS, `${CRONS}.bad`)
      tell(ownerLines.cronImportBad())
    }
  }
}

export function startupNotes(o: { dir: string; code: string; version: string; envFile: string; store: Pick<Store, 'load' | 'save'>; say: (text: string) => Promise<boolean>; tokens: Parameters<typeof checkScopes>[0] }) {
  const { dir: DIR, store } = o
  const updated = updatedNote(DIR, o.code, o.version)
  if (updated) { log(updated); void o.say(ownerNotice('updated', updated)).then(sent => { if (sent) clearUpdatedFrom(DIR) }) }
  const unplaced = unknownNames(readSettings(o.envFile).config).join(', ')
  const told = `${DIR}/config-unknown-told`
  if (unplaced && (existsSync(told) ? readFileSync(told, 'utf8') : '') !== unplaced) {
    void o.say(ownerLines.settingsUnplaced(unplaced))
      .then(sent => { if (sent) writeFileSync(told, unplaced) })
  }
  const SCOPES_TOLD = 'slack-scopes-told'
  void checkScopes(o.tokens).then(m => {
    const { send, told } = scopeDm(m, store.load(SCOPES_TOLD) as string | undefined)
    if (send) void o.say(ownerNotice('scopesMissing', send)).then(sent => { if (sent) store.save(SCOPES_TOLD, told) })
    else store.save(SCOPES_TOLD, told)
  }).catch(e => log(`scope check failed: ${e}`))
}

export const CATCH_UP = 10 * 60_000

type Missed = { keep?: string[]; before?: number; first?: (source: string) => boolean; failed?: (source: string) => void }

export function replayMissed(store: Pick<Store, 'unhandled' | 'handled'>, replayOf: (connector: string) => ((source: string, payload: string) => Promise<unknown>) | undefined, now: number, o: Missed = {}) {
  const missed = store.unhandled(now - CATCH_UP, o.keep, o.failed, o.before)
  const drop = o.failed ?? ((source: string) => store.handled(source))
  if (missed.length) log(`replaying ${missed.length} message${missed.length === 1 ? '' : 's'} the last run heard but never handled`)
  for (const r of missed) {
    const replay = replayOf(r.connector)
    if (o.first && !o.first(r.source)) { log('not replaying', logKey(r.source), 'a second time'); drop(r.source) }
    else if (replay) void replay(r.source, r.payload).catch(e => { log('replay failed', logKey(r.source), e); o.failed?.(r.source) })
    else { log('cannot replay', logKey(r.source), '(its connector is off)'); drop(r.source) }
  }
}

export async function claimHub(dir: string, sock: string): Promise<number> {
  if (await askSocket(sock, { type: 'board' }, 2000).then(() => true, () => false)) {
    log('another hub is running and answers on its socket, so this one exits')
    process.exit(0)
  }
  if (!await hubLock(`${dir}/hub.lock`)) {
    log('another hub holds the hub lock, so this one exits')
    process.exit(0)
  }
  return Date.now()
}

export function exitOnSignals(dir: string) {
  process.on('unhandledRejection', e => log('unhandled', e))
  for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) process.on(sig, () => { log(`stopped by ${sig}`); noteExit(dir, 'restart'); process.exit(0) })
  process.on('uncaughtException', e => { log('crashed', e); noteExit(dir, 'crash', e); process.exit(1) })
}

export function importThreadsFile(store: Pick<Store, 'importThreads'>, file: string, botDm: string) {
  if (!existsSync(file)) return
  const r = store.importThreads(JSON.parse(readFileSync(file, 'utf8')), botDm, Date.now())
  log(`moved threads.json into the store: ${r.imported} threads${r.skipped.length ? `, skipped ${r.skipped.join(' ')}` : ''}`)
  renameSync(file, `${file}.imported`)
}

export async function nameUnnamed(store: Pick<Store, 'unnamed' | 'name'>, placeOf: (chat: string) => Promise<string>) {
  for (const t of store.unnamed()) {
    const place = await placeOf(t.chat).catch(() => t.chat)
    if (place !== t.chat) store.name(t.key, place)
  }
}
