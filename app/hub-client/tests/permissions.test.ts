import { test } from 'node:test'
import assert from 'node:assert/strict'
import { shortGrant } from '../permissions.ts'

test('a grant reads as one short line, and names the person when it is about one', () => {
  const short = (what: string, name?: string) => shortGrant(what, name)
  assert.equal(short('Automations can use Linear: create comment without asking'), 'Automations can use Linear: create comment')
  assert.equal(short('x can use any built-in tool, the shell included, without asking'), 'x can use every built-in tool')
  assert.equal(short('Can ask invoice-watch to run'), 'Someone can ask invoice-watch to run')
  assert.equal(short('Owns invoice-watch'), 'Someone owns invoice-watch')
  assert.equal(short('Claude Code runs Bash(npm test:*) without asking'), 'Claude Code runs Bash(npm test:*)')
  assert.equal(short('Can ask invoice-watch to run', 'Bo Test'), 'Bo Test can ask invoice-watch to run')
  assert.equal(short('Owns invoice-watch', 'Bo Test'), 'Bo Test owns invoice-watch')
  assert.equal(short('Trusted teammate', 'Bo Test'), 'Trusted teammate: Bo Test')
  assert.equal(short('Read the site status.example.com', 'Bo Test'), 'Read the site status.example.com')
  assert.equal(short('Trusted teammate'), 'Trusted teammate')
})
