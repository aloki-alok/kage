import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { connectorStates } from '../../core/connect.ts'
import { namesTerminal } from '../../core/terminal-words.ts'
import { readSettings } from '../../runtime/config-files.ts'
import { githubSetup } from '../connect-github.ts'

type Made = { id: number; slug: string; key: string; secret: string; ownerId: number; url: string }
const MADE: Made = { id: 11, slug: 'kage-octo-test', key: 'pem', secret: 'whsec', ownerId: 4242, url: 'https://github.com/apps/kage-octo-test' }

function setup(o: { host?: string | undefined; login?: { login: string; id?: number } | undefined; config?: object } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'kage-ghsetup-'))
  const envFile = join(dir, 'env')
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ version: 1, ...o.config }))
  writeFileSync(join(dir, 'secrets.json'), '{}', { mode: 0o600 })
  const made: { finish: (e?: Error) => void; args?: { login: string; hook: string } } = { finish: () => {} }
  const routes: string[] = []
  let calls = 0
  const createApp = ((a: { login: string; hook: string; open: (url: string) => void }) => {
    calls++
    made.args = a
    return new Promise<Made>((resolve, reject) => {
      a.open('http://127.0.0.1:5555/')
      made.finish = e => (e ? reject(e) : resolve(MADE))
    })
  }) as never
  const setupFlow = githubSetup({ envFile, tunnelHost: () => ('host' in o ? o.host : 'mac.tail-test.ts.net'), login: () => ('login' in o ? o.login : { login: 'octo-test', id: 4242 }), createApp, routeOn: () => routes.push('on') })
  const state = () => connectorStates(readSettings(envFile)).github.state
  return { setupFlow, made, routes, state, envFile, calls: () => calls }
}

test('without a public address the owner gets the steps, and no page opens', async () => {
  const t = setup({ host: undefined })
  const r = await t.setupFlow.start()
  assert.ok('unsupported' in r && /Public address/.test(r.unsupported))
  assert.deepEqual([t.calls(), t.routes, 'unsupported' in r && namesTerminal(r.unsupported)], [0, [], false])
})

test('without a GitHub account name the owner gets the steps', async () => {
  const t = setup({ login: undefined })
  const r = await t.setupFlow.start()
  assert.ok('unsupported' in r && /GitHub username/.test(r.unsupported))
  assert.equal('unsupported' in r && namesTerminal(r.unsupported), false)
})

test('connect returns the setup page, and the app is saved when GitHub hands it over', async () => {
  const t = setup()
  assert.deepEqual(await t.setupFlow.start(), { url: 'http://127.0.0.1:5555/' })
  assert.deepEqual([t.made.args?.login, t.made.args?.hook], ['octo-test', 'https://mac.tail-test.ts.net:8443/github'])
  assert.equal(t.state(), 'unset')
  t.made.finish()
  await new Promise(r => setTimeout(r, 20))
  const { config, secrets } = readSettings(t.envFile)
  assert.deepEqual([secrets.githubAppKey, secrets.githubSecret, config.connectors?.github?.app, config.connectors?.github?.login, config.connectors?.github?.userId], ['pem', 'whsec', { id: 11, slug: 'kage-octo-test' }, 'octo-test', 4242])
  assert.equal(t.state(), 'on')
  assert.deepEqual(t.routes, ['on'])
})

test('a second connect while the page is open gives the same page and starts nothing new', async () => {
  const t = setup()
  const a = await t.setupFlow.start(), b = await t.setupFlow.start()
  assert.deepEqual([a, t.calls()], [b, 1])
})

test('if GitHub refuses, nothing is saved and connect can run again', async () => {
  const t = setup()
  await t.setupFlow.start()
  t.made.finish(new Error('GitHub said no'))
  await new Promise(r => setTimeout(r, 20))
  assert.equal(t.state(), 'unset')
  await t.setupFlow.start()
  assert.equal(t.calls(), 2)
})

test('an app that is already set up is refused', async () => {
  const t = setup({ config: { connectors: { github: { login: 'octo-test', userId: 1, app: { id: 1, slug: 'kage-a' } } } } })
  writeFileSync(join(t.envFile, '..', 'secrets.json'), JSON.stringify({ githubAppKey: 'k', githubSecret: 's' }), { mode: 0o600 })
  assert.deepEqual(await t.setupFlow.start(), { refused: 'GitHub is already connected. Disconnect it first.' })
})
