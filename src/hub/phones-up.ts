import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { askBridge } from '../runtime/app-control.ts'
import type { Job } from '../runtime/jobs.ts'
import { log } from '../runtime/log.ts'
import { appToken } from '../runtime/owner-key.ts'
import { phoneStore } from '../runtime/phone-store.ts'

const TRIES = 5
const lastLine = (text: string) => text.trim().split('\n').at(-1)!.slice(0, 200)

export function phonesUp(o: { wanted: () => boolean; answers: () => Promise<boolean>; start: () => Promise<void> }): Job {
  let left = TRIES
  return { name: 'phones up', every: 60_000, run: async () => {
    if (!left) return
    if (!o.wanted() || await o.answers()) { left = 0; return }
    left--
    log('phones are on and the app is not running, so I start it')
    await o.start()
    if (await o.answers()) left = 0
  } }
}

export const startForPhones = (dir: string, code: string, ownerKey: string): Job => phonesUp({
  wanted: () => phoneStore(dir).setup.read().wanted,
  answers: async () => { const told = await askBridge(dir, appToken(ownerKey), 'status'); return !!told && told !== 'silent' },
  start: () => new Promise(done => {
    execFile(process.execPath, [join(code, 'src/cli/app.ts'), 'url'], (e, _, errors) => { if (e) log(`the app did not start for phones: ${lastLine(errors) || `exit ${e.code}`}`); done() })
  }),
})
