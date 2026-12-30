import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import type { Probe } from '../../core/host.ts'
import { resourceSampler } from '../host-groups.ts'

const SERVER = `
const http = require('node:http'), net = require('node:net')
const busy = ms => { const end = Date.now() + ms; while (Date.now() < end); }
const s = http.createServer((_, res) => { busy(20); res.end('ok'); process.stdout.write('served\\n') }).listen(0, '127.0.0.1', () => {
  const port = s.address().port
  const c = net.connect(port, '127.0.0.1', () => process.stdout.write(port + '\\n'))
  setInterval(() => c.write('GET / HTTP/1.1\\r\\nHost: x\\r\\n\\r\\n'), 200)
})
`

describe('a disposable dev server, read the way kage mem reads the machine', { skip: process.platform !== 'linux' && process.platform !== 'darwin', timeout: 30_000 }, () => {
  test('it is named, linked to its folder, port and client, active, and none of its secrets come out', async () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kage-devserver-')))
    writeFileSync(join(dir, 'vite'), SERVER)
    const child = spawn(process.execPath, [join(dir, 'vite'), '--token=sk-live-PLANTED', 'postgres://admin:hunter2@db/app'], { cwd: dir, env: { PATH: process.env.PATH, API_KEY: 'AKIAPLANTED' }, stdio: ['ignore', 'pipe', 'inherit'] })
    try {
      const said = createInterface({ input: child.stdout! })[Symbol.asyncIterator]()
      const port = Number((await said.next()).value)
      const sampler = resourceSampler(), probes: Probe[] = []
      await sampler.sample(probes)
      let served = 0
      child.stdout!.on('data', d => { served += String(d).split('served').length - 1 })
      for (const before = served; served < before + 2;) await once(child.stdout!, 'data')
      const groups = await sampler.sample(probes)
      const vite = groups.find(g => g.name === 'Vite' && g.processes.some(p => p.pid === child.pid))
      assert.ok(vite, JSON.stringify(groups.map(g => g.name)))
      assert.equal(vite.folder, dir)
      assert.ok(vite.listening.includes(port), `${vite.listening} lacks ${port}`)
      assert.ok(vite.clients >= 1, String(vite.clients))
      assert.equal(vite.activity.state, 'observed', vite.activity.text)
      const text = JSON.stringify({ groups, probes })
      for (const s of ['sk-live-PLANTED', 'hunter2', 'AKIAPLANTED']) assert.ok(!text.includes(s), s)
    } finally {
      child.kill()
    }
  })
})
