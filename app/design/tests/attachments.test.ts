import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addFiles, emptyHeld, lockFiles, markSaved, markUpload, removeFile, sentFiles, type Held } from '../attachments.ts'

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

test('while a send runs, the files being sent stay as they are', () => {
  const locked = markUpload(lockFiles(three(), true), 0, 0.5)
  const added = addFiles(locked, [file('d.txt')], Infinity)
  assert.deepEqual([added.files, added.uploads, added.sending], [locked.files, locked.uploads, true])
  assert.equal(removeFile(locked, 0), locked)
})

test('a file added while a send runs is named at once, and joins the next message when the send ends', () => {
  let held = addFiles(lockFiles(three(), true), [file('d.txt')], Infinity)
  assert.equal(held.notice, 'd.txt is kept for your next message.')
  held = addFiles(held, [file('e.txt')], Infinity)
  assert.equal(held.notice, '2 files are kept for your next message.')
  const failed = lockFiles(held, false)
  assert.deepEqual(failed.files.map(f => f.name), ['a.txt', 'b.txt', 'c.txt', 'd.txt', 'e.txt'])
  assert.equal(failed.notice, undefined)
  assert.deepEqual(lockFiles(failed, false).files.length, 5)
  assert.deepEqual(sentFiles(held).files.map(f => f.name), ['d.txt', 'e.txt'])
})

test('a file over the limit added while a send runs says so and is not kept', () => {
  const held = addFiles(lockFiles(three(), true), [file('big.mov')], 5)
  assert.match(held.notice!, /big\.mov is over the/)
  assert.deepEqual(sentFiles(held).files, [])
})

test('adding a file keeps the progress and saved refs of the files already held', () => {
  const held = lockFiles(markSaved(lockFiles(three(), true), 0, 'files/a.txt'), false)
  const more = addFiles(held, [file('d.txt')], Infinity)
  assert.deepEqual(more.files.map(f => f.name), ['a.txt', 'b.txt', 'c.txt', 'd.txt'])
  assert.deepEqual([0, 3].map(i => more.uploads[i]), [1, undefined])
  assert.deepEqual([0, 3].map(i => more.saved[i]), ['files/a.txt', undefined])
})

test('files added while a send runs stop at the limit at once, so none goes missing later', () => {
  const many = Array.from({ length: 25 }, (_, i) => new File(['x'], `${i}.txt`));
  const held = addFiles(lockFiles(emptyHeld, true), many, 1000);
  const next = sentFiles(held);
  assert.equal(held.later?.length, next.files.length);
  assert.match(held.notice ?? '', new RegExp(`${next.files.length} files are kept`));
  assert.match(held.notice ?? '', /20/);
});
