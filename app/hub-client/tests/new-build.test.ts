import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildWatch, holdReload, holdReloadWhile, pageBusy, whileSending } from '../new-build.ts'

function watched() {
  const page = { busy: false, reloads: 0 }
  const heard = buildWatch({ busy: () => page.busy, reload: () => { page.reloads++ } })
  return { page, serve: (build?: string) => heard(JSON.stringify({ build })) }
}

test('a page reloads once when another build is served, and never for the one it loaded with', () => {
  const { page, serve } = watched()
  serve('one'); serve('one')
  assert.equal(page.reloads, 0)
  serve('two'); serve('two'); serve('three')
  assert.equal(page.reloads, 1)
})

test('a busy page waits, then reloads when it is free', () => {
  const { page, serve } = watched()
  serve('one')
  page.busy = true
  serve('two'); serve('two')
  assert.equal(page.reloads, 0)
  page.busy = false
  serve('two')
  assert.equal(page.reloads, 1)
})

test('a beat that names no build, or cannot be read, reloads nothing', () => {
  const { page, serve } = watched()
  const heard = buildWatch({ busy: () => false, reload: () => { page.reloads++ } })
  serve(); serve('one'); serve(); serve('')
  heard('not json'); heard('null'); heard('{"build":7}')
  assert.equal(page.reloads, 0)
})

type Shown = { marked?: string; typed?: string }
const screen = ({ marked, typed }: Shown = {}) => ({
  querySelector: (selector: string) => (marked && selector.includes(marked) ? {} : null),
  querySelectorAll: () => [{ value: '' }, ...typed ? [{ value: typed }] : []],
})

test('a page is busy while a field holds words, a message waits to be sent, something is working or a dialog is open', () => {
  assert.equal(pageBusy(screen()), false)
  assert.equal(pageBusy(screen({ typed: 'half a sen' })), true)
  for (const marked of ['[aria-label="Send"]:not([data-hidden])', '[aria-busy="true"]', '[role="dialog"]']) assert.equal(pageBusy(screen({ marked })), true, marked)
})

test('a page is busy during a call and until a send ends, even one that fails', async () => {
  holdReload(true)
  assert.equal(pageBusy(screen()), true)
  holdReload(false)
  assert.equal(pageBusy(screen()), false)
  let fail: (e: Error) => void = () => {}
  const sending = whileSending(new Promise<void>((_, no) => { fail = no }))
  assert.equal(pageBusy(screen()), true)
  fail(new Error('dropped'))
  await assert.rejects(sending, /dropped/)
  assert.equal(pageBusy(screen()), false)
})

test('a page is busy while a chat that is not on screen still holds files', () => {
  let files = true
  holdReloadWhile(() => files)
  assert.equal(pageBusy(screen()), true)
  files = false
  assert.equal(pageBusy(screen()), false)
})
