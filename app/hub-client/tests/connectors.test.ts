import { test } from 'node:test'
import assert from 'node:assert/strict'
import { connectConnector, connectLabel, connectorNote, connectorSections, disconnectAsk, guidanceOf, readConnectors, recentLine, rowEnd, stateWord, connectorCount, guideFor, stillConnecting } from '../connectors.ts'

test('each connector shows one state from its setup and its health, carrying the hub next step when a row needs one', () => {
  const setup = { rows: [
    { name: 'github', state: 'on', step: '' },
    { name: 'sms', state: 'off', step: 'run kage connector on sms to turn it back on' },
    { name: 'email', state: 'unset', missing: ['connectors.email.address'], step: 'needs connectors.email.address: run kage connector on email in a terminal to be asked' },
    { name: 'meeting', state: 'on', step: '' },
    { name: 'whatsapp', state: 'on', step: '' },
    { name: 'browser', state: 'on', step: '' },
  ] }
  const health = { rows: [
    { name: 'github', on: true, bridgeDown: false, lastHeardAt: '2026-11-29T09:58:00Z', failedLastHour: 0, lastFailure: null },
    { name: 'meetings', on: true, bridgeDown: false, lastHeardAt: null, failedLastHour: 2, lastFailure: 'token expired' },
    { name: 'whatsapp', on: true, bridgeDown: true, lastHeardAt: null, failedLastHour: 0, lastFailure: null },
    { name: 'slack', on: true, transport: 'socket', bridgeDown: false, lastHeardAt: null, failedLastHour: 0, lastFailure: null },
    { name: 'jev', on: true, callsToday: 0, failedToday: 0 },
    { name: 7 },
  ] }
  assert.deepEqual(readConnectors(setup, health), [
    { name: 'meeting', title: 'Meetings', state: 'trouble', failed: 2, problem: "Something failed with Meetings. Kage's log has the full error." },
    { name: 'whatsapp', title: 'WhatsApp', state: 'trouble', failed: 0, problem: 'Kage lost its link to WhatsApp, so messages do not arrive.' },
    { name: 'sms', title: 'SMS', state: 'off', failed: 0, step: 'run kage connector on sms to turn it back on' },
    { name: 'email', title: 'Email', state: 'unset', failed: 0, step: 'needs connectors.email.address: run kage connector on email in a terminal to be asked' },
    { name: 'browser', title: 'Chrome', state: 'on', failed: 0 },
    { name: 'github', title: 'GitHub', state: 'on', failed: 0, heard: Date.parse('2026-11-29T09:58:00Z') },
    { name: 'jev', title: 'Jev', state: 'on', failed: 0 },
    { name: 'slack', title: 'Slack', state: 'on', failed: 0 },
  ])
})

test('guidance says what is missing and what happens next, in words, with no terminal command', () => {
  assert.equal(guidanceOf({ name: 'sms', state: 'unset', step: 'needs telnyxApiKey: run kage connector on sms in a terminal to be asked (docs/settings.md, "SMS")' }), 'Needs your Telnyx API key.')
  assert.equal(guidanceOf({ name: 'sms', state: 'unset', step: 'needs connectors.sms.from and connectors.sms.publicUrl and telnyxApiKey: run kage connector on sms in a terminal to be asked (docs/settings.md, "SMS")' }), 'Needs the number Kage texts from, its public web address, and your Telnyx API key.')
  assert.equal(guidanceOf({ name: 'browser', state: 'off', step: 'run kage connector on browser to turn it back on' }), 'It is off. Turn it back on when you are ready.')
  assert.equal(guidanceOf({ name: 'github', state: 'unset', step: 'run kage connector on github' }), 'Create the GitHub app once. Kage opens GitHub for you and saves its keys itself.')
  assert.equal(guidanceOf({ name: 'browser', state: 'unset', step: 'run kage connector on browser' }), 'Pair the Chrome extension once. Kage prepares it for you.')
  assert.equal(guidanceOf({ name: 'slack', state: 'unset', step: 'connect it from the Kage app, or in docs/settings.md, "Slack and identity"' }), 'Create a Slack app, then paste what it gives you.')
  assert.equal(guidanceOf({ name: 'slack', state: 'unset', create: 'https://api.slack.com/apps?new_app=1' }), 'Two short steps in Slack, and one paste here.')
  assert.equal(guidanceOf({ name: 'slack', state: 'unset', can: 'connect' }), undefined, 'the Slack app is already made, so there is nothing to create or paste')
  assert.equal(guidanceOf({ name: 'sms', state: 'trouble', problem: 'Its bridge is not answering' }), 'Its bridge is not answering')
  assert.equal(guidanceOf({ name: 'voice', state: 'on', step: '' }), undefined)
})

test('a row names the keys a person can paste for it, and a malformed list is dropped', () => {
  const setup = { rows: [{ name: 'slack', state: 'unset', keys: [{ key: 'slack.bot', label: 'Bot token' }, { key: 'nope' }] }, { name: 'sms', state: 'unset', keys: 'nope' }] }
  const views = readConnectors(setup, { rows: [] })
  assert.deepEqual(views.find(v => v.name === 'slack')!.keys, [{ key: 'slack.bot', label: 'Bot token' }])
  assert.deepEqual(rowEnd(views.find(v => v.name === 'slack')!), { word: 'Not set up' })
  assert.equal('keys' in views.find(v => v.name === 'sms')!, false)
})

test('a connectors answer that is not a list reads as no connectors, so the page shows its empty state', () => {
  assert.deepEqual(readConnectors(null, { rows: 'x' }), [])
})

test('each connector says what its Connect button does, and one the app has no word for just says Connect', () => {
  const table: [string, string][] = [['slack', 'Add to Slack'], ['github', 'Set up GitHub'], ['email', 'Sign in with Google'], ['google', 'Sign in with Google'], ['calendar', 'Sign in with Google'], ['whatsapp', 'Link with a QR code'], ['voice', 'Connect'], ['jev', 'Connect']]
  assert.deepEqual(table.map(([name]) => connectLabel(name)), table.map(([, label]) => label))
})

test('connect sends the bridge action and hands back the address to open, and a 404 says saving arrives later', async () => {
  const real = globalThis.fetch
  const sent: { url: string; body: string }[] = []
  globalThis.fetch = (async (url: string, init: RequestInit) => { sent.push({ url, body: String(init.body) }); return new Response(JSON.stringify({ url: 'https://example.com/auth' }), { status: 200 }) }) as typeof fetch
  try {
    assert.deepEqual(await connectConnector('slack'), { ok: true, url: 'https://example.com/auth' })
    assert.deepEqual(sent, [{ url: '/api/act/connect', body: '{"connector":"slack"}' }])
    globalThis.fetch = (async () => new Response('{}', { status: 404 })) as typeof fetch
    const missing = await connectConnector('slack')
    assert.equal(missing.ok, false)
    assert.match((missing as { why: string }).why, /next update/)
  } finally { globalThis.fetch = real }
})

test('connectors split into where people reach kage and what kage can use, and any other one lands in More', () => {
  const view = (name: string) => ({ name, title: name, state: 'on' as const, failed: 0 })
  const sections = connectorSections(['voice', 'jev', 'whatsapp', 'browser', 'slack', 'siri', 'google', 'email', 'sms', 'github', 'mac'].map(view))
  assert.deepEqual(sections.map(s => [s.title, s.rows.map(r => r.name)]), [
    ['Where people reach Kage', ['slack', 'whatsapp', 'voice', 'sms', 'siri']],
    ['What Kage can use', ['google', 'github', 'browser', 'mac']],
    ['More', ['jev']],
  ])
})

test('a way people reach kage says whether messages arrive and where Kage answers, and a tool says what kage may do with it', () => {
  assert.equal(connectorNote('slack', 'on'), 'Messages arrive. Kage answers in the same thread.')
  assert.equal(connectorNote('sms', 'unset'), 'Messages do not arrive yet. Kage will answer by text.')
  assert.equal(connectorNote('voice', 'off'), 'Calls do not arrive. Kage would answer out loud.')
  assert.equal(connectorNote('google', 'on'), 'Reads mail and calendar. Never sends.')
  assert.equal(connectorNote('jev', 'on'), 'Checks if posts from agents you listed need a reply.')
  assert.equal(connectorNote('meeting', 'on'), 'Writes notes from your meeting transcripts.')
  assert.match(connectorNote('browser', 'on') ?? '', /sends or posts on its own only when you asked/i)
  assert.equal(connectorNote('something-new', 'on'), undefined)
})

test('a tool that is on says Signed in or Allowed, and a way people reach kage keeps On', () => {
  assert.deepEqual([['google', 'on'], ['browser', 'on'], ['slack', 'on'], ['google', 'trouble']].map(([n, s]) => stateWord(n!, s as 'on' | 'trouble', s === 'on' ? 'On' : 'Having trouble')), ['Signed in', 'Allowed', 'On', 'Having trouble'])
})

test('names read the way the design says them', () => {
  const setup = { rows: ['browser', 'voice', 'mac', 'google'].map(name => ({ name, state: 'on' })) }
  assert.deepEqual(readConnectors(setup, { rows: [] }).map(c => [c.name, c.title]).sort(), [['browser', 'Chrome'], ['google', 'Google'], ['mac', 'Screen'], ['voice', 'Voice calls']])
})

test('a connector the hub says has trouble shows Having trouble with the hub reason, even when its health row is calm', () => {
  const setup = { rows: [{ name: 'google', state: 'trouble', reason: 'Google no longer accepts the access you gave Kage. Sign in to Google again from the Kage app.', step: 'x' }] }
  assert.deepEqual(readConnectors(setup, { rows: [] }), [{ name: 'google', title: 'Google', state: 'trouble', failed: 0, problem: 'Google no longer accepts the access you gave Kage. Sign in to Google again from the Kage app.', step: 'x' }])
})

test('a row shows a button only when the hub says its setup can finish, and otherwise shows its state', () => {
  const view = (name: string, state: 'on' | 'off' | 'unset' | 'trouble', can?: 'connect' | 'link' | 'disconnect') => ({ name, title: name, state, failed: 0, ...(can && { can }) })
  const end = (v: ReturnType<typeof view>) => rowEnd(v)
  assert.deepEqual(end(view('slack', 'unset', 'connect')), { word: 'Not set up' })
  assert.deepEqual(end(view('github', 'unset', 'connect')), { button: { label: 'Set up GitHub', action: 'connect' } })
  assert.deepEqual(end(view('whatsapp', 'trouble', 'link')), { button: { label: 'Link again', action: 'link' } })
  assert.deepEqual(end(view('google', 'trouble', 'connect')), { button: { label: 'Sign in with Google', action: 'connect' } })
  assert.deepEqual(end(view('slack', 'on', 'disconnect')), { button: { label: 'Disconnect', action: 'disconnect' } })
  assert.deepEqual(end(view('slack', 'unset')), { word: 'Not set up' })
  assert.deepEqual(end(view('voice', 'unset')), { word: 'Not set up' })
  assert.deepEqual(end(view('sms', 'off')), { word: 'Off' })
  assert.deepEqual(end(view('whatsapp', 'on')), { word: 'On' })
  assert.deepEqual(end(view('google', 'on')), { word: 'Signed in' })
  assert.deepEqual(end(view('browser', 'on')), { word: 'Allowed' })
  assert.deepEqual(end(view('github', 'trouble')), { word: 'Having trouble' })
})

test('Google says coming soon in its note until it is on', () => {
  const SOON = "Coming soon. Gmail and Calendar arrive with Kage's own Google sign-in"
  for (const state of ['off', 'unset'] as const) assert.equal(connectorNote('google', state), SOON)
  assert.equal(connectorNote('google', 'on'), 'Reads mail and calendar. Never sends.')
})

test('the hub row passes can through to the view', () => {
  const got = readConnectors({ rows: [{ name: 'whatsapp', state: 'on', can: 'link' }, { name: 'sms', state: 'unset', can: 'bogus' }] }, { rows: [] })
  assert.deepEqual(got.map(c => [c.name, c.can]), [['sms', undefined], ['whatsapp', 'link']])
})

test('disconnect asks first and says what is lost', () => {
  assert.deepEqual(disconnectAsk({ name: 'github', title: 'GitHub' }), { title: 'Disconnect GitHub?', lose: 'Kage deletes the keys of its GitHub app, so tags on GitHub stop reaching it. To connect again you set up a new app. The old app stays on GitHub until you delete it there.' })
  assert.deepEqual(disconnectAsk({ name: 'google', title: 'Google' }), { title: 'Disconnect Google?', lose: 'Kage forgets this sign-in, so it can no longer read your mail or calendar, and work that reads them stops. The grant stays in your Google account until you remove it at myaccount.google.com/permissions.' })
  assert.deepEqual(disconnectAsk({ name: 'linear', title: 'Linear' }), { title: 'Disconnect Linear?', lose: 'Work that uses Linear stops until you connect it again.' })
})

test('a connector that waits reads as not live yet with its next step, never as on or off', () => {
  const setup = { rows: [{ name: 'voice', state: 'waiting', step: 'Saved. Kage starts it by itself once no task is running.' }, { name: 'google', state: 'waiting', step: 'x', can: 'disconnect' }, { name: 'github', state: 'waiting', step: 'y', can: 'install' }] }
  const views = readConnectors(setup, { rows: [{ name: 'voice', on: false }] })
  assert.deepEqual(views.map(v => [v.name, v.state]), [['github', 'waiting'], ['google', 'waiting'], ['voice', 'waiting']])
  assert.equal(guidanceOf(views[2]!), 'Saved. Kage starts it by itself once no task is running.')
  assert.equal(stateWord('google', 'waiting', 'Not live yet'), 'Not live yet')
  assert.deepEqual(rowEnd(views[0]!), { button: { label: 'Install on GitHub', action: 'install' } })
  assert.equal(connectorNote('google', 'waiting'), 'Reads mail and calendar. Never sends.')
  assert.equal(connectorNote('voice', 'waiting'), 'Calls do not arrive. Kage would answer out loud.')
})

test('a connector that should run and keeps failing to start has trouble, it is not Off', () => {
  const views = readConnectors({ rows: [{ name: 'siri', state: 'on' }] }, { rows: [{ name: 'siri', on: false, failedLastHour: 1, lastFailure: 'siri could not listen: port in use' }] })
  assert.deepEqual(views.map(v => [v.state, v.problem]), [['trouble', 'Another program uses the port this needs. Change Local port here, or close that program.']])
})

test('a channel that was never linked offers to link, not to link again', () => {
  assert.deepEqual(rowEnd({ name: 'whatsapp', state: 'unset', can: 'link' }), { button: { label: 'Link with a QR code', action: 'link' } });
});

test('a connector nobody set up says the next step in plain words, never a key name or a docs path', () => {
  const steps = { slack: 'connect it from the Kage app, or in docs/settings.md, "Slack and identity"', whatsapp: 'needs wahaApiKey and whatsappHookHmacKey: run kage connector on whatsapp in a terminal to be asked (docs/settings.md, "WhatsApp")', voice: 'needs voiceToken: run kage connector on voice in a terminal to be asked (docs/settings.md, "Voice and calls")', siri: 'needs siriToken: run kage connector on siri in a terminal to be asked (docs/settings.md, "Ask Kage from Siri")' }
  for (const [name, step] of Object.entries(steps)) {
    const said = guidanceOf({ name, state: 'unset', step })
    assert.ok(said, name)
    assert.doesNotMatch(said, /docs|_|token:|hmac|key/i, name)
  }
  assert.match(guidanceOf({ name: 'whatsapp', state: 'unset', step: steps.whatsapp })!, /The guide has each step/)
})

test('the count on the page counts the cards on the page', () => {
  const view = (name: string, state: 'on' | 'unset') => ({ name, title: name, state, failed: 0 })
  assert.deepEqual(connectorCount([view('slack', 'on'), view('email', 'on'), view('sms', 'unset')]), { on: 1, all: 2 })
})

test('a log line of a failed connector becomes words a person can act on, and a sentence stays as it is', () => {
  const said = (name: string, lastFailure: string) => guidanceOf(readConnectors({ rows: [{ name, state: 'on' }] }, { rows: [{ name, on: true, failedLastHour: 1, lastFailure }] })[0]!)
  assert.equal(said('email', 'mail poll failed: The security token included in the request is invalid.'), 'Kage cannot read its mailbox. Check the email settings here.')
  assert.equal(said('sms', 'sms send failed: ref-4f2a 401'), 'A text could not be handled. Check the SMS settings here.')
  assert.equal(said('siri', 'siri could not listen: port in use'), 'Another program uses the port this needs. Change Local port here, or close that program.')
  assert.equal(guidanceOf({ name: 'google', state: 'trouble', problem: 'Google no longer accepts the access you gave Kage.' }), 'Google no longer accepts the access you gave Kage.')
})

test('a connector that connects stops counting as one that is still being connected', () => {
  const list = readConnectors({ rows: [{ name: 'github', state: 'on' }, { name: 'google', state: 'waiting' }, { name: 'browser', state: 'unset' }] }, { rows: [] })
  assert.deepEqual(['github', 'google', 'browser', 'gone'].filter(name => stillConnecting(list, name)), ['browser', 'gone'])
})

test('a connector with setup outside the app has a guide, and one finished in the app has none', () => {
  assert.match(guideFor('whatsapp') ?? '', /docs\/settings\.md#set-up-whatsapp$/)
  assert.match(guideFor('siri') ?? '', /docs\/siri\.md$/)
  assert.equal(guideFor('github'), undefined)
})

test('a log line never reaches the screen: a person reads what broke, and a lost connection never blames the settings', () => {
  const says = (name: string, lastFailure: string, more = {}) => readConnectors({ rows: [{ name, state: 'on' }] }, { rows: [{ name, on: true, failedLastHour: 2, lastFailure, ...more }] })[0]!.problem;
  assert.equal(says('whatsapp', 'whatsapp bridge repair failed: Command failed: /srv/kage/waha/up.sh Image waha:1', { bridgeDown: true }), 'Kage lost its link to WhatsApp, so messages do not arrive.');
  assert.equal(says('email', 'mail poll failed: getaddrinfo ENOTFOUND sqs.example.com'), 'Kage could not connect to Email. Check the internet connection where Kage runs.');
  assert.equal(says('github', 'github could not read the events it missed: fetch failed'), 'Kage could not connect to GitHub. Check the internet connection where Kage runs.');
  assert.equal(says('email', 'mail poll failed: socket hang up'), 'Kage could not connect to Email. Check the internet connection where Kage runs.');
  assert.equal(says('email', 'mail poll failed: AccessDenied'), 'Kage cannot read its mailbox. Check the email settings here.');
  assert.equal(says('whatsapp', 'whatsapp bridge repair failed: fetch failed'), "Something failed with WhatsApp. Kage's log has the full error.", 'its bridge runs on this computer, so the internet is not the cause');
  assert.equal(says('github', 'github approve sweep failed: 403 /repos/x'), "Something failed with GitHub. Kage's log has the full error.");
});

test('how often it failed and when it last worked is one plain line, and says nothing when nothing is known', () => {
  const now = Date.parse('2026-11-29T10:00:00Z'), at = (hours: number) => now - hours * 3_600_000;
  assert.equal(recentLine({ state: 'trouble', failed: 14, heard: at(5) }, now), 'Failed 14 times in the last hour. Last activity 5h ago.');
  assert.equal(recentLine({ state: 'trouble', failed: 1 }, now), 'Failed once in the last hour.');
  assert.equal(recentLine({ state: 'on', failed: 0, heard: now - 10_000 }, now), 'Last activity just now.');
  assert.equal(recentLine({ state: 'unset', failed: 0 }, now), undefined);
});

test('a mailbox that broke hours ago still shows trouble, and does not claim it failed in the last hour', () => {
  const [email] = readConnectors({ rows: [{ name: 'email', state: 'on' }] }, { rows: [{ name: 'email', on: true, failedLastHour: 0, lastFailure: 'mail poll failed: AccessDenied' }] });
  assert.deepEqual([email!.state, email!.problem, recentLine(email!, 0)], ['trouble', 'Kage cannot read its mailbox. Check the email settings here.', undefined]);
});
