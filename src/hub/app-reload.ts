import { join } from 'node:path'
import type { Told } from '../runtime/app-control.ts'
import { codeOf } from '../runtime/app-build.ts'
import type { Job } from '../runtime/jobs.ts'
import { log } from '../runtime/log.ts'
import { askApp, startApp } from './phones-up.ts'

const TRIES = 5

export function appReload(o: { hub: string; onDisk: () => string; app: () => Promise<Told | 'silent' | undefined>; start: () => Promise<void> }): Job {
  let left = TRIES
  return { name: 'app reload', every: 60_000, run: async () => {
    if (!left) return
    const told = await o.app()
    if (!told || told === 'silent' || told.refused || !told.port) return
    if (told.code === o.hub) { left = 0; return }
    if (told.talking !== false || o.onDisk() !== o.hub) return
    left--
    log('the app still runs the code from before the update, so I start it again')
    await o.start()
  } }
}

export function reloadApp(dir: string, code: string, ownerKey: string): Job {
  const entry = join(code, 'src/cli/app.ts'), onDisk = () => codeOf(entry)
  return appReload({ hub: onDisk(), onDisk, app: () => askApp(dir, ownerKey), start: () => startApp(code, 'reload', 'after an update') })
}

export function pageRebuild(_: { settled: () => boolean; onDisk: () => string; app: () => Promise<Told | 'silent' | undefined>; unbuilt: () => string | undefined; build: () => Promise<void> }): Job {
  return { name: 'app page', every: 60_000, run: () => {} }
}

export function rebuildPage(_dir: string, _code: string, _ownerKey: string): Job {
  return { name: 'app page', every: 60_000, run: () => {} }
}
