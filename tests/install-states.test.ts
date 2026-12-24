import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { brokenSettings, CHOICE, STUCK, unreadableService } from '../src/core/install-plan.ts'
import type { Prepare } from '../src/runtime/desktop-start.ts'
import { put, serviceFor, servicePath, services, world, type World } from './fake-bundle.ts'

type Sees = 'opens' | 'the other Kage' | keyof typeof STUCK | 'unreadable' | 'settings'
type Outcome = [sees: Sees, disk: string]
type State = { is: string; make: (w: World) => Promise<Partial<Prepare> | void> | Partial<Prepare> | void; open: Outcome; use?: Outcome }

const current = (w: World) => join(w.support, 'current')
const settings = (w: World, text = '{"version":1}') => put(join(w.home, '.config', 'kage', 'config.json'), text)
const chats = (w: World) => put(join(w.home, '.config', 'kage', 'kage.db'), 'chats')
const down = (w: World) => rmSync(join(w.home, 'hub-up'), { force: true })
const up = (w: World) => put(join(w.home, 'hub-up'), '')
const staysDown = (w: World) => { down(w); put(join(w.home, 'hub-stays-down'), '') }
const ours = async (w: World) => { await w.open(); writeFileSync(join(w.home, 'service-calls'), '') }
const stopped = async (w: World) => { await ours(w); down(w) }
const held = { locked: async () => true }
const checkout = (w: World) => {
  put(join(w.home, 'kage', 'src', 'cli', 'app.ts'), 'mine')
  mkdirSync(join(w.home, 'kage', 'node_modules'), { recursive: true })
}
const elsewhere = (w: World) => {
  put(join(w.home, 'code', 'hub.ts'), 'mine')
  put(servicePath(w, 'oldname'), serviceFor(join(w.home, 'code', 'hub.ts')))
}
const newerCore = async (w: World) => {
  put(join(w.bundle, 'package.json'), '{"version":"2.0.0"}')
  await stopped(w)
  put(join(w.bundle, 'package.json'), '{"version":"1.0.0"}')
}

const STATES: State[] = [
  { is: 'an empty computer', make: () => {}, open: ['opens', 'core service started'] },
  { is: 'the read only copy of a new download', make: w => { const to = join(w.root, 'AppTranslocation'); renameSync(w.resources, to); return { bundle: join(to, 'kage') } }, open: ['move', ''] },
  { is: 'settings and chats, no owner in sight', make: chats, open: ['already', ''], use: ['opens', 'core service started'] },
  { is: 'settings, no owner, a silent hub holds the lock', make: w => { chats(w); return held }, open: ['already', ''], use: ['other', ''] },
  { is: 'a silent hub holds the lock on an empty computer', make: () => held, open: ['other', ''] },
  { is: 'a checkout that never ran', make: checkout, open: ['checkout', ''] },
  { is: 'a checkout with its hub running', make: w => { checkout(w); up(w) }, open: ['the other Kage', ''] },
  { is: 'another service, its folder there, stopped', make: elsewhere, open: ['elsewhere', ''] },
  { is: 'another service that cannot be read', make: w => { elsewhere(w); chmodSync(servicePath(w, 'oldname'), 0) }, open: ['unreadable', ''] },
  { is: 'an empty service file and no sign of ours', make: w => put(servicePath(w), ''), open: ['elsewhere', ''] },
  { is: 'a hub that answers and is not ours', make: up, open: ['the other Kage', ''] },
  { is: 'a service whose folder is missing', make: w => { put(servicePath(w, 'oldname'), serviceFor('/Volumes/absent-disk/kage/hub.ts')); chats(w) }, open: ['missing', ''], use: ['opens', 'core service started aside'] },
  { is: 'ours and running', make: ours, open: ['opens', ''] },
  { is: 'ours and stopped', make: stopped, open: ['opens', 'started'] },
  { is: 'ours with a damaged core, stopped', make: async w => { await stopped(w); rmSync(join(current(w), 'hub.ts')) }, open: ['opens', 'core started'] },
  { is: 'ours with a damaged core, running', make: async w => { await ours(w); rmSync(join(current(w), 'hub.ts')) }, open: ['the other Kage', ''] },
  { is: 'ours with an empty service file', make: async w => { await stopped(w); writeFileSync(servicePath(w), '') }, open: ['opens', 'service started'] },
  { is: 'ours with a cut service file', make: async w => { await stopped(w); truncateSync(servicePath(w), 60) }, open: ['opens', 'service started'] },
  { is: 'ours with a service file that cannot be read', make: async w => { await stopped(w); chmodSync(servicePath(w), 0) }, open: ['unreadable', ''] },
  { is: 'our service hung, a restart helps', make: async w => { await stopped(w); put(join(w.home, 'service-running'), ''); return held }, open: ['opens', 'started'] },
  { is: 'our service hung, a restart does not help', make: async w => { await ours(w); staysDown(w); put(join(w.home, 'service-running'), ''); return held }, open: ['hung', 'started'] },
  { is: 'a silent hub that is not our service holds the lock', make: async w => { await stopped(w); return held }, open: ['other', ''] },
  { is: 'the same with a damaged core', make: async w => { await stopped(w); rmSync(join(current(w), 'hub.ts')); return held }, open: ['other', ''] },
  { is: 'ours, whole, will not start', make: async w => { await ours(w); staysDown(w) }, open: ['silent', 'core started'] },
  { is: 'an older app, newer core whole, will not start', make: async w => { await newerCore(w); staysDown(w) }, open: ['newest', 'started'] },
  { is: 'an older app, newer core damaged', make: async w => { await newerCore(w); rmSync(join(current(w), 'hub.ts')) }, open: ['newest', ''] },
  { is: 'ours under another name, settings broken', make: async w => { await stopped(w); renameSync(servicePath(w), servicePath(w, 'renamed')); settings(w, '{ broken') }, open: ['settings', ''] },
  { is: 'ours, settings cannot be read', make: async w => { await stopped(w); chmodSync(join(w.home, '.config', 'kage', 'config.json'), 0) }, open: ['settings', ''] },
  { is: 'an older app, settings it does not know, stopped', make: async w => { await newerCore(w); settings(w, '{"version":1,"later":true}') }, open: ['newest', ''] },
]

const inode = (path: string) => existsSync(path) ? statSync(path).ino : undefined
const textOf = (path: string) => { try { return readFileSync(path, 'utf8') } catch { return 'unreadable' } }
const onDisk = (w: World) => ({
  core: inode(join(current(w), 'hub.ts')),
  service: JSON.stringify(services(w).map(f => [f, textOf(join(servicePath(w), '..', f))])),
  aside: existsSync(join(w.support, 'replaced-services')) ? readdirSync(join(w.support, 'replaced-services')).length : 0,
})
const STARTS = /enable --now| start | restart |bootstrap|kickstart/

async function observe(w: World, more: Partial<Prepare>): Promise<{ sees: string; disk: string }> {
  const before = onDisk(w)
  writeFileSync(join(w.home, 'service-calls'), '')
  const sees = await w.open({ waitMs: 300, ...more }).then(
    got => got.kind === 'core' ? 'opens' : got.ifStuck ?? 'the other Kage', (e: Error) => e.message)
  const after = onDisk(w)
  const disk = [after.core !== before.core && 'core', after.service !== before.service && 'service', STARTS.test(w.calls()) && 'started', after.aside > before.aside && 'aside']
  return { sees, disk: disk.filter(Boolean).join(' ') }
}

function said(w: World, sees: Sees): string {
  if (sees === 'opens' || sees === 'the other Kage') return sees
  if (sees === 'settings') return brokenSettings(join(w.home, '.config', 'kage'))
  if (sees !== 'unreadable') return STUCK[sees]
  const name = services(w).some(file => file.includes('oldname')) ? 'oldname' : 'kagetestonly'
  return unreadableService(servicePath(w, name))
}

describe('every state of a computer, and each press', () => {
  for (const state of STATES) {
    for (const press of ['open', 'use'] as const) {
      test(`${state.is}, ${press}`, async () => {
        const w = world()
        const more = await state.make(w) ?? {}
        const [sees, disk] = state[press] ?? state.open
        assert.deepEqual(await observe(w, { ...more, chosen: press === 'use' }), { sees: said(w, sees), disk })
      })
    }
  }
})

test('the Use this app question says what it does', () => {
  assert.deepEqual(CHOICE, [STUCK.already, STUCK.missing])
  for (const question of CHOICE) assert.match(question, /\nUse this app runs Kage from this app\. Your settings and chats stay\.$/)
})

test('a disk that fills while the service file is written leaves no half file, and the next open works', async () => {
  const w = world()
  put(join(w.bin, 'cat'), '#!/bin/sh\necho "cat: write error: No space left on device" >&2; exit 1\n', 0o755)
  await assert.rejects(w.open(), { message: STUCK.full })
  assert.deepEqual(services(w), [])
  rmSync(join(w.bin, 'cat'))
  assert.equal((await w.open()).kind, 'core')
})

test('a second open takes the result of the first and does the work once', async () => {
  const w = world()
  put(join(w.home, 'hub-stays-down'), '')
  const steps: string[] = []
  const first = w.open({ waitMs: 1_500 }), second = w.open({ waitMs: 1_500, say: s => steps.push(s) })
  const results = await Promise.allSettled([first, second])
  for (const got of results) assert.equal(got.status === 'rejected' && got.reason.message, STUCK.silent)
  assert.equal(w.calls().split('\n').filter(l => /enable --now|bootstrap/.test(l)).length, 1, w.calls())
  assert.deepEqual(steps, [])
  rmSync(join(w.home, 'hub-stays-down'))
  assert.equal((await w.open()).kind, 'core')
})

test('a second open that presses Use this app does not take the answer of one that did not', async () => {
  const w = world()
  chats(w)
  const [first, second] = await Promise.allSettled([w.open(), w.open({ chosen: true })])
  assert.equal(first!.status, 'rejected')
  assert.equal(second!.status, 'fulfilled')
})

test('a hub that takes the lock while the core is copied is not restarted or replaced', async () => {
  const w = world()
  await stopped(w)
  writeFileSync(join(current(w), 'hub.ts'), 'BAD')
  put(join(w.home, 'hub-stays-down'), '')
  await assert.rejects(w.open({ waitMs: 300, locked: async () => w.calls() !== '' }), { message: STUCK.silent })
  assert.equal(readFileSync(join(current(w), 'hub.ts'), 'utf8'), 'BAD')
})

test('a hub that takes the lock during the copy is waited for, and no service is touched', async () => {
  const w = world()
  let asked = 0
  await assert.rejects(w.open({ waitMs: 300, locked: async () => asked++ > 0 }), { message: STUCK.other })
  assert.equal(w.calls(), '')
})
