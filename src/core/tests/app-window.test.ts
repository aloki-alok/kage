import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appWindowCommand, CHROME_MAC } from '../app-window.ts'

const URL = 'http://127.0.0.1:8798/open?t=abc'

test('on a Mac with Chrome the app opens in its own window with no tabs or address bar, and anywhere else in the default browser', () => {
  assert.deepEqual(appWindowCommand(URL, 'darwin', p => p === CHROME_MAC), [CHROME_MAC, `--app=${URL}`])
  assert.deepEqual(appWindowCommand(URL, 'darwin', () => false), ['open', URL])
  assert.deepEqual(appWindowCommand(URL, 'linux', () => true), ['xdg-open', URL])
})
