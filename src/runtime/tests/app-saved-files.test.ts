import { test } from 'node:test'
import assert from 'node:assert/strict'
import { call, setup } from './app-bridge-setup.ts'

test('a saved file shows only to the signed-in app, a picture inline and anything else as a download, and a link out of the files folder is refused', async t => {
  const { port, hub, signIn } = await setup(t)
  const ref = '/api/file?ref=C0TEST1_1.1/F0TEST1-image.png'
  assert.equal((await call(port, 'GET', ref)).status, 401)
  const cookie = await signIn()
  assert.equal((await call(port, 'GET', ref, { cookie, 'sec-fetch-site': 'cross-site' })).status, 403)
  const image = await call(port, 'GET', ref, { cookie, 'sec-fetch-site': 'same-origin' })
  assert.equal(image.status, 200)
  assert.equal(image.headers['content-type'], 'image/png')
  assert.equal(image.headers['x-content-type-options'], 'nosniff')
  assert.equal(image.headers['content-disposition'], undefined)
  const svg = await call(port, 'GET', '/api/file?ref=C0TEST1_1.1/F0TEST2-chart.svg', { cookie, 'sec-fetch-site': 'same-origin' })
  assert.equal(svg.status, 200)
  assert.equal(svg.headers['content-type'], 'application/octet-stream')
  assert.match(String(svg.headers['content-disposition']), /^attachment/)
  assert.equal(svg.body, '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
  assert.ok(image.body.startsWith('\uFFFDPNG'))
  assert.equal((await call(port, 'GET', '/api/file?ref=C0TEST1_1.1/F0TEST3-key.png', { cookie, 'sec-fetch-site': 'same-origin' })).status, 404)
  assert.equal((await call(port, 'GET', '/api/file?ref=C0TEST1_1.1/F0TEST9-gone.png', { cookie, 'sec-fetch-site': 'same-origin' })).status, 404)
  assert.equal(hub.asked.length, 0)
})

test('a saved file over 25 MB is refused, so one huge upload cannot stall the app', async t => {
  const { port, signIn } = await setup(t)
  const cookie = await signIn()
  const huge = await call(port, 'GET', '/api/file?ref=C0TEST1_1.1/F0TEST4-huge.png', { cookie, 'sec-fetch-site': 'same-origin' })
  assert.equal(huge.status, 413)
})

test('a saved PDF opens in the app as a PDF, not only as a download', async t => {
  const { port, signIn } = await setup(t)
  const cookie = await signIn()
  const pdf = await call(port, 'GET', '/api/file?ref=C0TEST1_1.1/F0TEST5-report.pdf', { cookie, 'sec-fetch-site': 'same-origin' })
  assert.equal(pdf.status, 200)
  assert.equal(pdf.headers['content-type'], 'application/pdf')
  assert.equal(pdf.headers['content-disposition'], undefined)
  assert.equal(pdf.headers['x-content-type-options'], 'nosniff')
  assert.equal(pdf.headers['content-security-policy'], "default-src 'none'")
})
