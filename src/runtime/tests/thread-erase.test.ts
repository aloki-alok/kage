import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openStore } from '../store.ts'
import { eraseThread } from '../thread-meta.ts'

function setup(sessions: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'kage-erase-'))
  const project = join(root, 'project'), files = join(root, 'files')
  mkdirSync(project)
  mkdirSync(files)
  const store = openStore(':memory:')
  store.saveSessions(sessions)
  for (const id of new Set(Object.values(sessions))) writeFileSync(join(project, `${id}.jsonl`), '{}')
  const folder = (name: string) => { mkdirSync(join(files, name), { recursive: true }); writeFileSync(join(files, name, 'F1-pic.png'), 'x') }
  return { store, project, files, folder, has: (id: string) => existsSync(join(project, `${id}.jsonl`)), hasFolder: (name: string) => existsSync(join(files, name)) }
}

test('an erase that stops before the rows are deleted leaves nothing behind once it is retried', () => {
  const w = setup({ 'C1:1.2': 'a', 'C1:1.2#side-x': 'b', 'C1:9.9': 'c' })
  w.folder('C1_1.2')
  const real = w.store.eraseThread
  let calls = 0
  const flaky = { load: w.store.load, save: w.store.save, sessions: w.store.sessions, threadSessions: w.store.threadSessions, eraseThread: (k: string) => { if (calls++ === 0) throw new Error('crash'); real(k) } }
  assert.throws(() => eraseThread({ store: flaky, project: w.project, files: w.files }, 'C1:1.2'), /crash/)
  assert.deepEqual(Object.keys(w.store.sessions()).sort(), ['C1:1.2', 'C1:1.2#side-x', 'C1:9.9'])
  eraseThread({ store: flaky, project: w.project, files: w.files }, 'C1:1.2')
  assert.deepEqual(Object.keys(w.store.sessions()), ['C1:9.9'])
  assert.deepEqual([w.has('a'), w.has('b'), w.has('c'), w.hasFolder('C1_1.2')], [false, false, true, false])
})

test('an agent key shares its thread folder, so the folder goes only when no other key uses it', () => {
  const w = setup({ 'ag/C1:1.2': 'a', 'C1:1.2': 'b' })
  w.folder('C1_1.2')
  eraseThread({ store: w.store, project: w.project, files: w.files }, 'ag/C1:1.2')
  assert.equal(w.hasFolder('C1_1.2'), true)
  assert.deepEqual([w.has('a'), w.has('b')], [false, true])
  eraseThread({ store: w.store, project: w.project, files: w.files }, 'C1:1.2')
  assert.equal(w.hasFolder('C1_1.2'), false)
  const v = setup({ 'ag/C1:1.2': 'a', 'C1:1.2': 'b' })
  v.folder('C1_1.2')
  eraseThread({ store: v.store, project: v.project, files: v.files }, 'C1:1.2')
  assert.equal(v.hasFolder('C1_1.2'), true)
})

test('a thread key matches its own lanes exactly: other cases and longer keys stay', () => {
  const w = setup({ 'C1:1.2': 'a', 'C1:1.2#side-b': 'b', 'c1:1.2#side-a': 'c', 'C1:1.23': 'd', 'C1:1.2_x': 'e', 'C1:1.2%': 'f' })
  eraseThread({ store: w.store, project: w.project, files: w.files }, 'C1:1.2')
  assert.deepEqual(Object.keys(w.store.sessions()).sort(), ['C1:1.2%', 'C1:1.23', 'C1:1.2_x', 'c1:1.2#side-a'])
  assert.deepEqual(['a', 'b', 'c', 'd', 'e', 'f'].map(w.has), [false, false, true, true, true, true])
})
