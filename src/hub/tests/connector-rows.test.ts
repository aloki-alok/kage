import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { connectorSetupRows } from '../config.ts'
import type { Config } from '../../core/config.ts'

function slackRow(config: Config, secrets: object = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'kage-rows-'))
  writeFileSync(join(dir, 'config.json'), JSON.stringify(config))
  writeFileSync(join(dir, 'secrets.json'), JSON.stringify(secrets), { mode: 0o600 })
  return connectorSetupRows(join(dir, 'env'), { config, secrets }).find(r => r.name === 'slack') as { state: string; create?: string }
}

test('Slack that is not set up comes with a link that makes the app under the name of this Kage', () => {
  const { state, create } = slackRow({ version: 1, name: 'atlas' })
  assert.equal(state, 'unset')
  const link = new URL(create!)
  assert.equal(link.origin + link.pathname, 'https://api.slack.com/apps')
  const manifest = JSON.parse(link.searchParams.get('manifest_json')!)
  assert.equal(manifest.features.bot_user.display_name, 'atlas')
  assert.equal(manifest.settings.socket_mode_enabled, true)
})

test('Slack over a web address gets no link, because its app needs an address this link does not hold', () => {
  assert.equal(slackRow({ version: 1, name: 'atlas', slack: { transport: 'http' } }).create, undefined)
})

test('the link stays while tokens are pasted one by one, and goes once Slack has both or is set up', () => {
  const create = (slack: object) => slackRow({ version: 1, name: 'atlas' }, { slack }).create
  assert.ok(create({ app: 'xapp-test' }))
  assert.ok(create({ bot: 'xoxb-test' }))
  assert.ok(create({ user: 'xoxp-test' }))
  assert.equal(create({ bot: 'xoxb-test', user: 'xoxp-test' }), undefined)
  assert.equal(create({ bot: 'xoxb-test', user: 'xoxp-test', app: 'xapp-test' }), undefined)
})
