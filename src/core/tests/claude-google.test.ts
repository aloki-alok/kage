import { test } from 'node:test'
import assert from 'node:assert/strict'
import { claudeGoogleOf } from '../claude-google.ts'
import { connectorRows, connectorStates, googleRows } from '../connect.ts'

const GMAIL = ['search_threads', 'get_thread', 'create_draft', 'list_drafts', 'list_labels', 'send_email', 'authenticate'].map(t => `mcp__claude_ai_Gmail__${t}`)
const CAL = ['list_events', 'get_event', 'create_event', 'delete_event'].map(t => `mcp__claude_ai_Google_Calendar__${t}`)
const NONE = { gmail: false, calendar: false }

test('Gmail counts as connected only through its read and search tools', () => {
  assert.deepEqual(claudeGoogleOf(GMAIL).gmail, ['mcp__claude_ai_Gmail__search_threads', 'mcp__claude_ai_Gmail__get_thread'])
  assert.deepEqual(claudeGoogleOf(['mcp__claude_ai_Gmail__authenticate', 'mcp__claude_ai_Gmail__complete_authentication']).gmail, [])
})

test('Calendar is its own line and keeps only read tools', () => {
  assert.deepEqual(claudeGoogleOf([...GMAIL, ...CAL]).calendar, ['mcp__claude_ai_Google_Calendar__list_events', 'mcp__claude_ai_Google_Calendar__get_event'])
  assert.deepEqual(claudeGoogleOf(GMAIL).calendar, [])
})

test('tools of other servers never count, even with a Gmail-like name', () => {
  assert.deepEqual(claudeGoogleOf(['mcp__gmail__search_threads', 'mcp__claude_ai_Gmailer__search_threads', 'mcp__kage__gmail_search']), { gmail: [], calendar: [] })
})

const settings = (google?: { access: string; refresh: string }) => ({ config: { version: 1 }, secrets: google ? { google } : {} }) as Parameters<typeof connectorStates>[0]
const OWN = { access: 'a', refresh: 'r' }

test('google is on through Claude with no token of Kage', () => {
  assert.deepEqual(connectorStates({ ...settings(), claude: { gmail: true, calendar: false } }).google, { state: 'on' })
})

test('with no Claude connector and no own token, google is off with the Claude steps', () => {
  const s = connectorStates({ ...settings(), claude: NONE })
  assert.deepEqual(s.google, { state: 'off' })
  assert.equal(googleRows(s, NONE, false)[0]!.step, 'Connect Gmail and Google Calendar in Claude, then come back')
})

test('Kage own token stays a second path and names itself', () => {
  const s = connectorStates({ ...settings(OWN), claude: NONE })
  assert.deepEqual(s.google, { state: 'on' })
  assert.deepEqual(googleRows(s, NONE, true).map(r => [r.name, r.state, r.via]), [['google', 'on', 'own'], ['calendar', 'on', 'own']])
})

test('Claude wins when both paths exist, and calendar is a separate line', () => {
  const claude = { gmail: true, calendar: false }
  const s = connectorStates({ ...settings(OWN), claude })
  assert.deepEqual(googleRows(s, claude, true).map(r => [r.name, r.state, r.via]), [['google', 'on', 'claude'], ['calendar', 'on', 'own']])
})

test('calendar is off when only Gmail is connected in Claude', () => {
  const claude = { gmail: true, calendar: false }
  const rows = googleRows(connectorStates({ ...settings(), claude }), claude, false)
  assert.deepEqual(rows.map(r => [r.name, r.state]), [['google', 'on'], ['calendar', 'off']])
  assert.match(rows[1]!.step, /Google Calendar in Claude/)
})

test('without Claude facts the states stay the own-token ones', () => {
  assert.equal(connectorStates(settings()).google.state, 'unset')
  assert.equal(connectorRows(connectorStates(settings())).some(r => (r.name as string) === 'calendar'), false)
})
