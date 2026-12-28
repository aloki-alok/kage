import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { ownerLines } from '../core/messages.ts'
import { askBridge } from '../runtime/app-control.ts'
import type { Job } from '../runtime/jobs.ts'
import { log } from '../runtime/log.ts'
import { appToken } from '../runtime/owner-key.ts'
import { phoneStore } from '../runtime/phone-store.ts'

const TRIES = 5
const MISSES_BEFORE_RESTART = 2
const lastLine = (text: string) => text.trim().split('\n').at(-1)!.slice(0, 200)

type Phones = { wanted: () => boolean; closed: () => boolean; answers: () => Promise<boolean>; start: () => Promise<void>; gaveUp: () => void }

export function phonesUp(o: Phones): Job {
  let left = TRIES, seen = false, missed = 0, untold = false
  return { name: 'phones up', every: 60_000, run: async () => {
    if (!o.wanted()) { left = 0; untold = false; return }
    if (await o.answers()) { left = TRIES; seen = true; missed = 0; untold = false; return }
    if (seen && (o.closed() || ++missed < MISSES_BEFORE_RESTART)) return
    if (!left) {
      if (untold) o.gaveUp()
      untold = false
      return
    }
    left--
    log('phones are on and the app is not running, so I start it')
    await o.start()
    if (await o.answers()) { seen = true; missed = 0; untold = !left }
    else if (!left) o.gaveUp()
  } }
}

export const askApp = (dir: string, ownerKey: string) => askBridge(dir, appToken(ownerKey), 'status')
export const startApp = (code: string, mode: 'url' | 'reload' | 'build', why: string) => new Promise<void>(done => {
  execFile(process.execPath, [join(code, 'src/cli/app.ts'), mode], (e, _, errors) => { if (e) log(`the app did not start ${why}: ${lastLine(errors) || `exit ${e.code}`}`); done() })
})

export const startForPhones = (dir: string, code: string, ownerKey: string, notify: (text: string) => void): Job => phonesUp({
  closed: () => existsSync(join(dir, 'app.closed')),
  gaveUp: () => notify(ownerLines.phonesDown()),
  wanted: () => phoneStore(dir).setup.read().wanted,
  answers: async () => { const told = await askApp(dir, ownerKey); return !!told && told !== 'silent' },
  start: () => startApp(code, 'url', 'for phones'),
})
