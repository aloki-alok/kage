import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

const HERE = 'http://127.0.0.1:8798'
const script = readFileSync(new URL('../desktop/src/chat-files.js', import.meta.url), 'utf8')

async function clicked(address: string, { answer = 200, download = '' }: { answer?: number; download?: string } = {}) {
  const saved: string[] = [], heard: ((event: object) => void)[] = []
  const { href, origin, pathname, search } = new URL(address, HERE)
  let followed = true
  runInNewContext(script, {
    URL, URLSearchParams, location: { origin: HERE },
    addEventListener: (_: string, hear: (event: object) => void) => heard.push(hear),
    fetch: async () => new Response('x', { status: answer }),
    document: { createElement: () => ({ href: '', download: '', click() { saved.push(`${this.href} as ${this.download}`) } }) },
  })
  const link = { href, origin, pathname, search, download }
  for (const hear of heard) hear({ target: { closest: () => link }, preventDefault: () => { followed = false } })
  await new Promise(setImmediate)
  return { saved, followed }
}
const FILE = '/api/file?ref=mac-1%2Freport%20final.pdf'

test('a chat file opened or saved in the Mac app is saved under its name', async () => {
  assert.deepEqual(await clicked(FILE), { saved: [`${HERE}${FILE} as report final.pdf`], followed: false })
  assert.deepEqual(await clicked(FILE, { download: 'Report, final.pdf' }), { saved: [`${HERE}${FILE} as Report, final.pdf`], followed: false })
})

test('a missing or too large chat file is never saved as the refusal', async () => {
  for (const answer of [401, 404, 413]) for (const download of ['', 'report final.pdf']) {
    assert.deepEqual(await clicked(FILE, { answer, download }), { saved: [], followed: false })
  }
})

test('every other link in the Mac app works as before', async () => {
  for (const address of ['/chat/dm', '/api/files', 'https://example.com/api/file?ref=a%2Fb.pdf']) {
    assert.deepEqual(await clicked(address), { saved: [], followed: true })
  }
})
