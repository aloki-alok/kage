import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { openDb, openReadOnly, readDb } from '../sqlite.ts'

const file = () => `${mkdtempSync(`${tmpdir()}/kage-sqlite-`)}/kage.db`

describe('kage.db opens one way for writers and one way for readers', () => {
  test('a writer turns on WAL, so readers never wait on it', () => {
    const db = openDb(file())
    assert.equal(db.prepare('pragma journal_mode').get()?.journal_mode, 'wal')
  })
  test('a reader gets the rows, and the empty value for a missing file or a failed read', () => {
    const path = file()
    openDb(path).exec("create table t (v text); insert into t values ('a')")
    assert.deepEqual(readDb(path, [] as unknown[], db => db.prepare('select v from t').all().map(r => r.v)), ['a'])
    assert.deepEqual(readDb(`${path}.missing`, [], () => ['never']), [])
    assert.deepEqual(readDb(path, [], () => { throw new Error('bad row') }), [])
  })
  test('a command that reads waits for another process that holds the file', async () => {
    const path = file(), db = openDb(path)
    db.exec("create table t (v text); insert into t values ('a')")
    db.close()
    const HOLDER = `const { DatabaseSync } = require('node:sqlite')
      const db = new DatabaseSync(process.argv[1])
      db.exec('pragma locking_mode = exclusive; begin exclusive')
      console.log('held')
      setTimeout(() => db.close(), 300)`
    const holder = spawn(process.execPath, ['-e', HOLDER, path], { stdio: ['ignore', 'pipe', 'inherit'] })
    await once(holder.stdout, 'data')
    const reader = openReadOnly(path)
    assert.deepEqual(reader.prepare('select v from t').all().map(r => r.v), ['a'])
    reader.close()
    await once(holder, 'exit')
  })
  test('a reader cannot write', () => {
    const path = file()
    openDb(path).exec('create table t (v text)')
    assert.equal(readDb(path, 'refused', db => { db.exec("insert into t values ('a')"); return 'wrote' }), 'refused')
  })
})
