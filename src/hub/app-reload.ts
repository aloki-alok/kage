import { join } from 'node:path'
import type { Told } from '../runtime/app-control.ts'
import { codeOf, unbuiltSource } from '../runtime/app-build.ts'
import { codeStamp } from '../runtime/code-stamp.ts'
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

export function pageRebuild(o: { settled: () => boolean; onDisk: () => string; app: () => Promise<Told | 'silent' | undefined>; unbuilt: () => string | undefined; build: () => Promise<void> }): Job {
  let tried = { source: '', times: 0 }
  return { name: 'app page', every: 60_000, run: async () => {
    const source = o.unbuilt()
    if (!source || !o.settled()) return
    if (tried.source !== source) tried = { source, times: 0 }
    if (tried.times >= TRIES) return
    const told = await o.app()
    if (!told || told === 'silent' || told.refused || !told.port || told.talking !== false || told.code !== o.onDisk()) return
    tried.times++
    log('the app still shows the screens from before the update, so I build them again')
    await o.build()
  } }
}

export function rebuildPage(dir: string, code: string, ownerKey: string): Job {
  const booted = codeStamp(code), entry = join(code, 'src/cli/app.ts')
  return pageRebuild({
    settled: () => codeStamp(code) === booted, onDisk: () => codeOf(entry), app: () => askApp(dir, ownerKey),
    unbuilt: () => unbuiltSource(join(code, 'app')), build: () => startApp(code, 'reload', 'with the new screens'),
  })
}
