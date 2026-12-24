import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readUpload, uploadFile } from '../upload.ts'

const DID_NOT_FINISH = { why: 'That file did not finish uploading. Try again.' }

class DroppedRequest {
  upload = {}
  status = 0
  responseText = ''
  withCredentials = false
  onload: (() => void) | undefined
  onerror: (() => void) | undefined
  open() {}
  setRequestHeader() {}
  send() { queueMicrotask(() => this.onerror?.()) }
}

test('a connection that drops mid-upload says the file did not finish, not that the app stopped', async () => {
  Object.assign(globalThis, { XMLHttpRequest: DroppedRequest })
  assert.deepEqual(await uploadFile('dm', new File(['x'], 'photo.jpg')), DID_NOT_FINISH)
})

test('an upload the bridge gave up on says the file did not finish', () => {
  assert.deepEqual(readUpload(408, { error: 'that took too long to arrive' }), DID_NOT_FINISH)
})
