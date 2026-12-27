import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { isRedirect, SLACK_RETURN, wayBack } from '../src/core/oauth.ts'

const page = readFileSync(new URL('../docs/site/slack/index.html', import.meta.url), 'utf8')
const script = /<script>([\s\S]+?)<\/script>/.exec(page)![1]!
const HEX = 'ab'.repeat(24)

function visit(search: string) {
  const words: Record<string, { textContent: string }> = { headline: { textContent: '' }, detail: { textContent: '' } }
  let went: string | undefined
  runInNewContext(script, { URL, URLSearchParams, location: { search, replace: (to: string) => { went = to } }, document: { getElementById: (id: string) => words[id] } })
  return { went, headline: words.headline!.textContent }
}

test('the page takes the state Kage makes back to the port Kage listens on, with the code', () => {
  const { state, redirect } = wayBack('slack', 'http://127.0.0.1:8798/oauth/callback', HEX)
  assert.equal(redirect, SLACK_RETURN)
  const went = new URL(visit(`?code=c-1&state=${state}`).went!)
  assert.ok(isRedirect(went.origin + went.pathname))
  assert.deepEqual([went.port, went.searchParams.get('code'), went.searchParams.get('state')], ['8798', 'c-1', state])
})

test('a declined request goes back too, so Kage can say so', () => {
  assert.equal(new URL(visit(`?error=access_denied&state=8798-${HEX}`).went!).searchParams.get('error'), 'access_denied')
})

for (const state of ['', '8798', `80-${HEX}`, `99999-${HEX}`, `8798@evil.example.test-${HEX}`, `8798.evil.example.test-${HEX}`, `8798-${HEX}/../x`]) test(`the state "${state.slice(0, 32)}" goes nowhere`, () => {
  const got = visit(`?code=c&state=${encodeURIComponent(state)}`)
  assert.deepEqual(got, { went: undefined, headline: 'Start from Kage' })
})
