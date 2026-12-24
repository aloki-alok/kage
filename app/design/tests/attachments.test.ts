import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addFiles, emptyHeld, lockFiles, markSaved, markUpload, removeFile, type Held } from '../attachments.ts'

const file = (name: string) => ({ name, size: 10 }) as File
const three = (): Held => addFiles(emptyHeld, [file('a.txt'), file('b.txt'), file('c.txt')], Infinity)

test('a file that failed to upload, or one already saved, can still be removed once the send stops', () => {
  let held = lockFiles(three(), true)
  held = markSaved(held, 0, 'files/a.txt')
  held = markUpload(held, 1, 'failed')
  held = lockFiles(held, false)
  const left = removeFile(held, 1)
  assert.deepEqual(left.files.map(f => f.name), ['a.txt', 'c.txt'])
  assert.deepEqual([0, 1].map(i => left.uploads[i]), [1, undefined])
  assert.deepEqual([0, 1].map(i => left.saved[i]), ['files/a.txt', undefined])
})

test('a retry knows which files are already saved, so they are not uploaded twice', () => {
  const held = lockFiles(markSaved(lockFiles(three(), true), 0, 'files/a.txt'), false)
  assert.deepEqual([0, 1, 2].map(i => held.saved[i]), ['files/a.txt', undefined, undefined])
})

test('while a send runs, adding or removing a file changes nothing', () => {
  const locked = markUpload(lockFiles(three(), true), 0, 0.5)
  assert.equal(addFiles(locked, [file('d.txt')], Infinity), locked)
  assert.equal(removeFile(locked, 0), locked)
})

test('adding a file keeps the progress and saved refs of the files already held', () => {
  const held = lockFiles(markSaved(lockFiles(three(), true), 0, 'files/a.txt'), false)
  const more = addFiles(held, [file('d.txt')], Infinity)
  assert.deepEqual(more.files.map(f => f.name), ['a.txt', 'b.txt', 'c.txt', 'd.txt'])
  assert.deepEqual([0, 3].map(i => more.uploads[i]), [1, undefined])
  assert.deepEqual([0, 3].map(i => more.saved[i]), ['files/a.txt', undefined])
})
