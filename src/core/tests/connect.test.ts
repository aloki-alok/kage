import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { choiceAsk, connectAsks, connectLines, connectorRows, connectorStates, halfSetLines, liveStates, withSecret, type ConnectorName } from '../connect.ts'
import type { Config, Secrets } from '../config.ts'

const settings = (config: Partial<Config>, secrets: Partial<Secrets> = {}) => ({ config: { version: 1, ...config } as Config, secrets: secrets as Secrets })

describe('one table says whether each connector is on', () => {
  test('a connector with every setting it needs is on, and GitHub counts a token or a webhook secret', () => {
    const s = connectorStates(settings(
      { connectors: { github: { login: 'me', userId: 1, app: { id: 1, slug: 'kage-me' } }, email: { address: 'k@x.io', queue: 'q', ownerEmail: 'o@x.io' }, sms: { from: '+14155550100', publicUrl: 'https://kage.example.test/sms', telnyxPublicKey: 'p' } } },
      { githubSecret: 's', githubAppKey: 'k', browserToken: 'b', voiceToken: 'v', siriToken: 's', waha: { WAHA_API_KEY: 'w', WHATSAPP_HOOK_HMAC_KEY: 'h' }, meetingToken: 'm', telnyxApiKey: 'k', slack: { bot: 'b', user: 'u', app: 'a' }, google: { access: 'a', refresh: 'r' } }))
    assert.deepEqual(Object.values(s).map(c => c.state), ['on', 'on', 'on', 'on', 'on', 'on', 'on', 'on', 'on', 'on'])
    assert.equal(connectorStates(settings({ connectors: { github: { login: 'me' } } }, { githubSecret: 's' })).github.state, 'unset')
  })

  test('a bare GitHub token does not make GitHub on, and Slack needs its app or signing secret', () => {
    assert.equal(connectorStates(settings({ connectors: { github: { login: 'me' } } }, { githubToken: 't' })).github.state, 'unset')
    assert.deepEqual(connectorStates(settings({}, { slack: { bot: 'b', user: 'u' } })).slack, { state: 'unset', missing: ['slack.app'], partial: true })
    assert.deepEqual(connectorStates(settings({}, { slack: { bot: 'b', user: 'u', signing: 's' } })).slack, { state: 'on' })
    assert.deepEqual(connectorStates(settings({}, { google: { access: 'a' } })).google, { state: 'unset', missing: ['google.refresh'], partial: true })
  })

  test('a connector missing a setting names each one it lacks', () => {
    const s = connectorStates(settings({ connectors: { github: { login: 'me' }, email: { address: 'k@x.io' } } }))
    const missing = (c: typeof s.github) => c.state === 'unset' ? c.missing : []
    assert.deepEqual([missing(s.github), missing(s.email), missing(s.voice)], [['connectors.github.app.id', 'connectors.github.userId', 'githubAppKey', 'githubSecret'], ['connectors.email.queue', 'connectors.email.ownerEmail'], ['voiceToken']])
    assert.deepEqual([s.github.state, s.email.state, s.voice.state], ['unset', 'unset', 'unset'])
  })

  test('a connector the owner turned off is off, whatever else is set', () => {
    const s = connectorStates(settings({ connectors: { voice: { on: false }, whatsapp: { on: false }, email: { on: false } } }, { voiceToken: 'v' }))
    assert.deepEqual([s.voice, s.whatsapp, s.email], [{ state: 'off' }, { state: 'off' }, { state: 'off' }])
  })
})

describe('kage connect lists every connector with the one step left', () => {
  test('one row per connector: on, off with how to turn it back on, or what it still needs', () => {
    const s = settings({ connectors: { github: { login: 'me', userId: 1, app: { id: 1, slug: 'kage-me' } }, voice: { on: false }, email: { address: 'k@x.io' } } }, { githubSecret: 's', githubAppKey: 'k', voiceToken: 'v' })
    assert.deepEqual(connectLines(connectorStates(s)), [
      'on     github    ',
      'unset  browser   run kage connector on browser',
      'unset  email     needs connectors.email.queue and connectors.email.ownerEmail: run kage connector on email in a terminal to be asked (docs/settings.md, "Email")',
      'off    voice     run kage connector on voice to turn it back on',
      'unset  siri      needs siriToken: run kage connector on siri in a terminal to be asked (docs/settings.md, "Ask Kage from Siri")',
      'unset  whatsapp  needs waha.WAHA_API_KEY and waha.WHATSAPP_HOOK_HMAC_KEY: run kage connector on whatsapp in a terminal to be asked (docs/settings.md, "WhatsApp")',
      'unset  meeting   needs meetingToken: run kage connector on meeting in a terminal to be asked (docs/settings.md, "Voice and calls")',
      'unset  sms       needs connectors.sms.from, connectors.sms.publicUrl, connectors.sms.telnyxPublicKey and telnyxApiKey: run kage connector on sms in a terminal to be asked (docs/settings.md, "SMS")',
      'unset  slack     connect it from the Kage app, or in docs/settings.md, "Slack and identity"',
      'unset  google    connect it from the Kage app, or in docs/settings.md, "Connect Google, GitHub and Slack from the app"',
    ].map(l => l.trimEnd()))
  })
})

test('connector rows give the setup step and only the names of missing settings', () => {
  const states = connectorStates(settings({ connectors: { voice: { on: false } } }, { browserToken: 'fixture-secret' }))
  const rows = connectorRows(states)
  assert.deepEqual(rows.map(row => row.name), Object.keys(states))
  assert.deepEqual(rows.find(row => row.name === 'browser'), { name: 'browser', state: 'on', step: '' })
  assert.deepEqual(rows.find(row => row.name === 'voice'), { name: 'voice', state: 'off', step: 'run kage connector on voice to turn it back on' })
  assert.deepEqual(rows.find(row => row.name === 'meeting'), {
    name: 'meeting', state: 'unset', missing: ['meetingToken'],
    step: 'needs meetingToken: run kage connector on meeting in a terminal to be asked (docs/settings.md, "Voice and calls")',
  })
  assert.doesNotMatch(JSON.stringify(rows), /fixture-secret|partial/)
})

describe('kage doctor names a connector left half set up', () => {
  test('a connector with some of its settings and not all fails with its one step, and one never set up or turned off says nothing', () => {
    const s = settings({ connectors: { github: { login: 'me' }, email: { address: 'k@x.io' }, whatsapp: { on: false } } }, { voiceToken: 'v' })
    assert.deepEqual(halfSetLines(connectorStates(s)).map(({ kind, text }) => ({ kind, text })), [
      { kind: 'fail', text: 'github is half set up: run kage connector on github' },
      { kind: 'fail', text: 'email is half set up: needs connectors.email.queue and connectors.email.ownerEmail: run kage connector on email in a terminal to be asked (docs/settings.md, "Email")' },
    ])
    assert.deepEqual(halfSetLines(connectorStates(settings({}))), [])
  })
})

describe('SMS needs the keys of the provider it uses', () => {
  const sms = { from: '+14155550100', publicUrl: 'https://kage.example.test/sms' }
  test('Telnyx, the default, needs its public key and API key, and Twilio the account SID and auth token', () => {
    const missing = (c: ReturnType<typeof connectorStates>['sms']) => c.state === 'unset' ? c.missing : [c.state]
    assert.deepEqual(missing(connectorStates(settings({ connectors: { sms } })).sms), ['connectors.sms.telnyxPublicKey', 'telnyxApiKey'])
    assert.deepEqual(missing(connectorStates(settings({ connectors: { sms: { ...sms, telnyxPublicKey: 'p' } } }, { telnyxApiKey: 'k' })).sms), ['on'])
    assert.deepEqual(missing(connectorStates(settings({ connectors: { sms: { ...sms, provider: 'twilio' } } }, { telnyxApiKey: 'k' })).sms), ['connectors.sms.accountSid', 'twilioAuthToken'])
    assert.deepEqual(missing(connectorStates(settings({ connectors: { sms: { ...sms, provider: 'twilio', accountSid: 'AC0TEST' } } }, { twilioAuthToken: 't' })).sms), ['on'])
    assert.deepEqual(missing(connectorStates(settings({}, {})).sms), ['connectors.sms.from', 'connectors.sms.publicUrl', 'connectors.sms.telnyxPublicKey', 'telnyxApiKey'])
  })
  test('SMS the owner turned off is off, and its row points at the SMS settings', () => {
    assert.deepEqual(connectorStates(settings({ connectors: { sms: { ...sms, on: false, telnyxPublicKey: 'p' } } }, { telnyxApiKey: 'k' })).sms, { state: 'off' })
    assert.equal(connectLines(connectorStates(settings({ connectors: { sms } }))).find(l => l.startsWith('unset  sms')), 'unset  sms       needs connectors.sms.telnyxPublicKey and telnyxApiKey: run kage connector on sms in a terminal to be asked (docs/settings.md, "SMS")')
  })
})

describe('kage connect asks for what is missing (#570)', () => {
  const empty = connectorStates({ config: {} as Config, secrets: {} as Secrets })
  const asked: ConnectorName[] = ['email', 'voice', 'whatsapp', 'meeting', 'sms']
  test('every missing setting of every asked connector has a question, so none falls back to a key name', () => {
    for (const n of asked) {
      const s = empty[n]
      assert.equal(s.state, 'unset')
      const asks = connectAsks(s.state === 'unset' ? s.missing : [])
      assert.deepEqual(asks.map(a => a.key).filter(k => s.state === 'unset' && s.missing.includes(k)), s.state === 'unset' ? s.missing : [])
      for (const a of asks) assert.ok(a.question.length > 10 && !a.question.includes('connectors.'), `${n} ${a.key}: ${a.question}`)
    }
  })
  test('a provider token is asked hidden, a plain value is asked in the open, and a token only Kage uses is made, not asked', () => {
    const kind = (k: string) => connectAsks([k]).find(a => a.key === k)!.kind
    assert.equal(kind('twilioAuthToken'), 'secret')
    assert.equal(kind('telnyxApiKey'), 'secret')
    assert.equal(kind('connectors.sms.from'), 'plain')
    assert.equal(kind('connectors.email.queue'), 'plain')
    assert.equal(kind('voiceToken'), 'made')
    assert.equal(kind('meetingToken'), 'made')
  })
  test('WhatsApp needs both bridge keys, since the hub refuses to start it without the signing key, and only the missing one is made', () => {
    const only = connectorStates({ config: {} as Config, secrets: { waha: { WAHA_API_KEY: 'k' } } as Secrets }).whatsapp
    assert.deepEqual(only, { state: 'unset', missing: ['waha.WHATSAPP_HOOK_HMAC_KEY'], partial: true })
    assert.deepEqual(connectAsks(['waha.WHATSAPP_HOOK_HMAC_KEY']).map(a => [a.key, a.kind]), [['waha.WHATSAPP_HOOK_HMAC_KEY', 'made']])
  })
  test('a made token another service must be given is shown once, and the bridge keys never are', () => {
    const shown = (k: string) => !!connectAsks([k])[0]!.show
    assert.deepEqual(['voiceToken', 'meetingToken', 'waha.WAHA_API_KEY', 'waha.WHATSAPP_HOOK_HMAC_KEY'].map(shown), [true, true, false, false])
  })
  test('an SMS number must be in E.164, and a public URL must end in /sms', () => {
    const check = (k: string, v: string) => connectAsks([k])[0]!.check?.(v)
    assert.equal(check('connectors.sms.from', '+14155550100'), undefined)
    assert.match(check('connectors.sms.from', '415 555 0100')!, /\+14155550100/)
    assert.equal(check('connectors.sms.publicUrl', 'https://x.ts.net/sms'), undefined)
    assert.match(check('connectors.sms.publicUrl', 'https://x.ts.net')!, /\/sms/)
  })
})

describe('a connector with a choice asks it first (#570)', () => {
  test('SMS with no provider asks which one, and takes only twilio or telnyx', () => {
    const a = choiceAsk('sms', {} as Config)!
    assert.equal(a.key, 'connectors.sms.provider')
    assert.deepEqual(a.choices, ['telnyx', 'twilio'])
    assert.equal(a.check!('twilio'), undefined)
    assert.match(a.check!('vonage')!, /telnyx or twilio/)
  })
  test('a provider already set, or another connector, asks nothing', () => {
    assert.equal(choiceAsk('sms', { connectors: { sms: { provider: 'twilio' } } } as Config), undefined)
    assert.equal(choiceAsk('email', {} as Config), undefined)
  })
})

describe('a connector that is on but cannot be used', () => {
  const signedIn = settings({}, { google: { access: 'a', refresh: 'r' } })
  test('trouble turns an on connector into one that has trouble, with a plain reason', () => {
    const s = connectorStates({ ...signedIn, trouble: { google: 'Sign in to Google again.' } })
    assert.deepEqual(s.google, { state: 'trouble', reason: 'Sign in to Google again.' })
    assert.deepEqual(connectorRows(s).find(r => r.name === 'google'), { name: 'google', state: 'trouble', reason: 'Sign in to Google again.', step: 'Sign in to Google again.' })
  })
  test('trouble on a connector that is not on changes nothing', () => {
    assert.equal(connectorStates({ ...settings({}), trouble: { google: 'x' } }).google.state, 'unset')
  })
})

describe('keys a person pastes instead of typing in a terminal', () => {
  const keysOf = (config: Partial<Config>, secrets: Partial<Secrets>, name: ConnectorName) =>
    connectorRows(connectorStates(settings(config, secrets)), secrets as Secrets, name === 'sms' ? 'telnyx' : undefined).find(r => r.name === name)
  test('an unset Slack row offers its four tokens, narrowed to the ones still missing', () => {
    assert.deepEqual(keysOf({}, {}, 'slack')!.keys, [
      { key: 'slack.bot', label: 'Bot token' },
      { key: 'slack.user', label: 'User token' },
      { key: 'slack.app', label: 'App-level token' },
      { key: 'slack.signing', label: 'Signing secret' },
    ])
    assert.deepEqual(keysOf({}, { slack: { bot: 'b' } }, 'slack')!.keys?.map(k => k.key), ['slack.user', 'slack.app', 'slack.signing'])
    assert.equal('keys' in keysOf({}, { slack: { bot: 'b', user: 'u', app: 'a', signing: 's' } }, 'slack')!, false)
    assert.equal('keys' in keysOf({}, {}, 'voice')!, false)
  })
  test('an SMS row offers the key for the provider in use, and withSecret sets flat and nested keys', () => {
    const sms = { from: '+14155550100', publicUrl: 'https://k.example.test/sms', provider: 'telnyx' as const, telnyxPublicKey: 'p' }
    assert.deepEqual(keysOf({ connectors: { sms } }, {}, 'sms')!.keys, [{ key: 'telnyxApiKey', label: 'Telnyx API key' }])
    assert.deepEqual(withSecret({}, 'telnyxApiKey', 'k'), { telnyxApiKey: 'k' })
    assert.deepEqual(withSecret({ slack: { bot: 'b' } }, 'slack.user', 'u'), { slack: { bot: 'b', user: 'u' } })
  })
})

describe('a connector that is set up but not working yet says so, with the next step', () => {
  const ready = settings({}, { voiceToken: 'v', browserToken: 'b' })
  const of = (now = ready, boot = ready, facts: Parameters<typeof liveStates>[1]['facts'] = {}) => liveStates(connectorStates(now), { boot: connectorStates(boot), config: now.config, facts })
  const reason = (s: ReturnType<typeof of>, name: ConnectorName) => { const x = s[name]; return x.state === 'waiting' ? x.reason : x.state }

  test('saved after the hub started: it waits for the restart, and is never read as on or off', () => {
    assert.match(reason(of(ready, settings({})), 'voice'), /^Saved\. Kage starts it by itself/)
    assert.equal(of(settings({}), settings({})).voice.state, 'unset')
  })

  test('Chrome with a token and no browser connected waits for Chrome', () => {
    assert.match(reason(of(ready, ready, { chromeConnected: false }), 'browser'), /Chrome is not connected/)
    assert.equal(reason(of(ready, ready, { chromeConnected: true }), 'browser'), 'on')
    assert.equal(reason(of(ready, ready, {}), 'browser'), 'on')
  })

  test('voice with no public address says calls may not arrive, until Kage has opened one or a call has come in', () => {
    const routed = settings({ tunnel: { provider: 'tailscale', targets: ['http://127.0.0.1:8787/voice'] } }, { voiceToken: 'v', browserToken: 'b' })
    assert.match(reason(of(), 'voice'), /no public address/)
    assert.equal(reason(of(routed, routed, { tunnelUp: true }), 'voice'), 'on')
    assert.match(reason(of(routed, routed, { tunnelUp: false }), 'voice'), /no public address/)
    assert.equal(reason(of(ready, ready, { voiceHeard: true }), 'voice'), 'on')
  })

  test('GitHub with no installation says to install the app', () => {
    const gh = settings({ connectors: { github: { app: { id: 1, slug: 'k' }, login: 'me', userId: 1 } } }, { githubAppKey: 'k', githubSecret: 's' })
    assert.match(reason(of(gh, gh, { githubInstalls: 0 }), 'github'), /not installed on any account/)
    assert.equal(reason(of(gh, gh, { githubInstalls: 2 }), 'github'), 'on')
    assert.equal(reason(of(gh, gh, {}), 'github'), 'on')
  })

  test('the row carries the reason as its next step', () => {
    const row = connectorRows(of(ready, ready, { chromeConnected: false })).find(r => r.name === 'browser')!
    assert.equal(row.state, 'waiting')
    assert.equal(row.step, 'Chrome is not connected now. Open Chrome, or open Settings and press Pair Chrome again.')
  })
})
