import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseKagelet, type Kagelet } from '../kagelets/kagelet.ts'
import { appHomeKey, appHomeLink } from '../conversations.ts'
import { connectorStates } from '../connect.ts'

const file = (thread: string) => `---\nthread: ${thread}\nschedule: 0 9 * * *\n---\nWatch the thing.\n`

test('a kagelet made with no Slack reports in its own app chat', () => {
  const got = parseKagelet('deploys', file(appHomeLink('deploys'))) as Kagelet
  assert.match(got.key, /^mac:kagelet-deploys#/)
  assert.equal(appHomeKey('kage:app/../x'), undefined)
  assert.equal(appHomeKey('kage:app/dm extra'), undefined)
})

test('Slack that is set up but off shows its reason in the app, not only "not set up"', () => {
  const got = connectorStates({ config: { version: 1 }, secrets: {}, trouble: { slack: 'slack.app is missing in secrets.json' } })
  assert.match(JSON.stringify(got.slack), /slack\.app is missing/)
})
