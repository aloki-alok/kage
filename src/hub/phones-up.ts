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

export const askApp = (dir: string, ownerKey: string) => askBridge(dir, appToken(ownerKey), 'status')
export const startApp = (code: string, mode: 'url' | 'reload' | 'build', why: string) => new Promise<void>(done => {
  execFile(process.execPath, [join(code, 'src/cli/app.ts'), mode], (e, _, errors) => { if (e) log(`the app did not start ${why}: ${lastLine(errors) || `exit ${e.code}`}`); done() })
})

export const startForPhones = (dir: string, code: string, ownerKey: string): Job => phonesUp({
  wanted: () => phoneStore(dir).setup.read().wanted,
  answers: async () => { const told = await askApp(dir, ownerKey); return !!told && told !== 'silent' },
  start: () => startApp(code, 'url', 'for phones'),
})
