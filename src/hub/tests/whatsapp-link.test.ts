import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { whatsappLink } from '../whatsapp-link.ts'

const PNG = Buffer.from('89504e470d0a1a0a', 'hex')

async function waha(t: { after: (f: () => void) => void }, status: string | undefined, posts = 201) {
  const calls: string[] = []
  const server = createServer((req, res) => {
    calls.push(`${req.method} ${req.url}`)
    if (req.headers['x-api-key'] !== 'k1') { res.writeHead(401).end(); return }
    if (req.url === '/ping') { res.writeHead(200).end('pong'); return }
    if (req.url === '/api/sessions/default' && req.method === 'GET') { status ? res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ status })) : res.writeHead(404).end(); return }
    if (req.url?.startsWith('/api/default/auth/qr')) { res.writeHead(200, { 'content-type': 'image/png' }).end(PNG); return }
    res.writeHead(posts, { 'content-type': 'application/json' }).end('{}')
  })
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  t.after(() => server.close())
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, calls }
}

test('a session that is WORKING answers WORKING and touches nothing', async t => {
  const w = await waha(t, 'WORKING')
  assert.deepEqual(await whatsappLink({ url: w.url, key: 'k1' })(), { status: 'WORKING' })
  assert.deepEqual(w.calls, ['GET /ping', 'GET /api/sessions/default'])
})

test('a session waiting for a scan answers with the QR as a picture the app can show', async t => {
  const w = await waha(t, 'SCAN_QR_CODE')
  assert.deepEqual(await whatsappLink({ url: w.url, key: 'k1' })(), { status: 'SCAN_QR_CODE', qr: `data:image/png;base64,${PNG.toString('base64')}` })
})

test('no session starts one, a stopped one starts, a failed one restarts, and each answers STARTING', async t => {
  const none = await waha(t, undefined)
  assert.deepEqual(await whatsappLink({ url: none.url, key: 'k1' })(), { status: 'STARTING' })
  assert.ok(none.calls.includes('POST /api/sessions'))
  const stopped = await waha(t, 'STOPPED')
  await whatsappLink({ url: stopped.url, key: 'k1' })()
  assert.ok(stopped.calls.includes('POST /api/sessions/default/start'))
  const failed = await waha(t, 'FAILED')
  await whatsappLink({ url: failed.url, key: 'k1' })(true)
  assert.ok(failed.calls.includes('POST /api/sessions/default/restart'))
})

test('a bridge that does not answer is refused in plain words, and a wrong key never leaks it', async t => {
  const away = await whatsappLink({ url: 'http://127.0.0.1:1', key: 'k1' })()
  assert.deepEqual(away, { refused: 'The WhatsApp bridge is not running on this Mac.' })
  const w = await waha(t, 'WORKING')
  const got = await whatsappLink({ url: w.url, key: 'wrong-key' })()
  assert.ok('refused' in got)
  assert.ok(!JSON.stringify(got).includes('wrong-key'))
})

test('a create or start the bridge rejects is refused with a plain reason, not left as STARTING', async t => {
  for (const status of [undefined, 'STOPPED']) {
    const w = await waha(t, status, 500)
    assert.deepEqual(await whatsappLink({ url: w.url, key: 'k1' })(true), { refused: 'The WhatsApp bridge would not start the session. Check it from the terminal with kage doctor.' })
  }
})

test('a FAILED session restarts only on the poll that opens the sheet, and a later poll that still sees FAILED refuses', async t => {
  const w = await waha(t, 'FAILED')
  const link = whatsappLink({ url: w.url, key: 'k1' })
  assert.deepEqual(await link(true), { status: 'STARTING' })
  assert.deepEqual(await link(false), { refused: 'WhatsApp could not start. Check the bridge from the terminal with kage doctor.' })
  assert.deepEqual(await link(false), { refused: 'WhatsApp could not start. Check the bridge from the terminal with kage doctor.' })
  assert.equal(w.calls.filter(c => c.endsWith('/restart')).length, 1)
})

test('WORKING tells the caller, so the row can refresh at once', async t => {
  const w = await waha(t, 'WORKING')
  let told = 0
  await whatsappLink({ url: w.url, key: 'k1', onWorking: () => { told++ } })()
  assert.equal(told, 1)
})
