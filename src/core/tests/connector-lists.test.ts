import { test } from 'node:test'
import assert from 'node:assert/strict'
import { connectorStates, connectorStep, OFF_NOTES, PORTS } from '../connect.ts'
import { APP_OPTIONS } from '../app-options.ts'
import { connectorHealth } from '../connector-health.ts'
import { isOffSlack, onlyOwnerSpeaks, ownerTypesIn, parseSessionKey, sessionKey, type Conversation } from '../conversations.ts'
import { unsupportedReason } from '../oauth.ts'
import { tunnelPlan, tunnelRoutes } from '../tunnel.ts'
import type { Config, Secrets } from '../config.ts'

const NAMES = ['github', 'browser', 'email', 'voice', 'siri', 'whatsapp', 'meeting', 'sms', 'slack', 'google'] as const

test('the connectors, in the order every screen and command lists them', () => {
  assert.deepEqual(Object.keys(connectorStates({ config: {} as Config, secrets: {} as Secrets })), NAMES)
})

test('ports, off notes, next steps and sign-in reasons', () => {
  assert.deepEqual(Object.entries(PORTS), [['voice', 8787], ['github', 8789], ['meeting', 8790], ['browser', 8791], ['sms', 8793], ['siri', 8794]])
  assert.deepEqual(OFF_NOTES, {
    browser: 'The extension stays in Chrome until you remove it at chrome://extensions.',
    email: 'The SES receiving rule and the SQS queue stay in AWS until you delete them there.',
    voice: 'Its public route stays open until you run kage tunnel on.',
    siri: 'Its tailnet route stays open until you run kage tunnel on. Your Shortcut keeps the token until you delete it.',
    whatsapp: 'The WAHA bridge keeps running in Docker until you stop its container.',
    sms: 'The number keeps its webhook at your provider until you change it there.',
    google: 'The grant stays in your Google account until you remove it at myaccount.google.com/permissions.',
    github: 'The sign-in stays in your GitHub settings until you revoke it at github.com/settings/applications.',
  })
  const asked = (name: string, doc: string) => `needs x: run kage connector on ${name} in a terminal to be asked (docs/settings.md, "${doc}")`
  const signedIn = (doc: string) => `connect it from the Kage app, or in docs/settings.md, "${doc}"`
  assert.deepEqual(NAMES.map(n => connectorStep(n, { state: 'unset', missing: ['x'], partial: false })), [
    'run kage connector on github', 'run kage connector on browser', asked('email', 'Email'), asked('voice', 'Voice and calls'), asked('siri', 'Ask Kage from Siri'), asked('whatsapp', 'WhatsApp'), asked('meeting', 'Voice and calls'), asked('sms', 'SMS'), signedIn('Slack and identity'), signedIn('Connect Google, GitHub and Slack from the app'),
  ])
  assert.deepEqual(NAMES.map(unsupportedReason), [
    undefined,
    'The browser links by installing the Kage extension in Chrome.',
    'Email uses an Amazon SES address, and has no sign-in.',
    'Voice has no sign-in. It uses a token Kage makes for your voice agent.',
    'Siri has no sign-in. It uses a token Kage makes for your Shortcut.',
    'WhatsApp links by scanning a QR code from the WhatsApp bridge, and the app cannot show that code yet.',
    'The meeting bot uses a token Kage makes, and has no sign-in.',
    'SMS uses your Twilio or Telnyx account keys, and has no sign-in.',
    undefined,
    undefined,
  ])
  assert.equal(unsupportedReason('constructor-x'), undefined)
})

test('where the owner types, and which places are the owner\'s alone', () => {
  const trust = ['slack', 'email', 'whatsapp', 'voice', 'sms', 'github', 'mac', 'siri', 'meeting'].map(c => [c, isOffSlack(c), ownerTypesIn(c), onlyOwnerSpeaks(c)])
  assert.deepEqual(trust, [
    ['slack', false, true, false],
    ['email', true, false, false],
    ['whatsapp', true, true, false],
    ['voice', true, false, false],
    ['sms', true, false, false],
    ['github', true, false, false],
    ['mac', true, true, true],
    ['siri', false, true, false],
    ['meeting', false, true, false],
  ])
})

test('each off-Slack connector keeps its session key prefix and kind, both ways', () => {
  const places: [Conversation['connector'], string, Conversation['kind']][] = [['email', 'mail:', 'mail'], ['whatsapp', 'wa:', 'chat'], ['voice', 'voice:', 'chat'], ['sms', 'sms:', 'chat'], ['github', 'gh:', 'chat'], ['mac', 'mac:', 'chat']]
  for (const [connector, prefix, kind] of places) {
    assert.equal(sessionKey({ connector, chat: '7', kind }), `${prefix}7`)
    assert.deepEqual(parseSessionKey(`${prefix}7`), { conversation: { connector, chat: '7', kind } })
  }
})

test('health lists connectors in its own order, says meetings, and reads each log prefix', () => {
  const health = connectorHealth(0)
  const rows = ['email', 'whatsapp', 'voice', 'siri', 'meetings', 'github', 'sms', 'jev', 'slack']
  assert.deepEqual(health.rows(0).map(r => r.name), rows)
  for (const [line, name] of [['mail on: x', 'email'], ['email on: x', 'email'], ['whatsapp on: x', 'whatsapp'], ['voice on: x', 'voice'], ['siri on: x', 'siri'], ['meeting on: x', 'meetings'], ['meetings on: x', 'meetings'], ['github on: x', 'github'], ['sms on: x', 'sms'], ['jev checks x', 'jev'], ['slack socket connected', 'slack']] as const) {
    const one = connectorHealth(0)
    one.see([line], 0)
    assert.deepEqual(one.rows(0).filter(r => r.on).map(r => r.name), [name], line)
  }
})

test('the tunnel routes and tailnet forwards, in order', () => {
  const settings = {
    config: { connectors: { github: { app: { id: 1, slug: 'k' }, login: 'o', userId: 2 }, sms: { provider: 'twilio', from: '+14155550100', publicUrl: 'https://x/sms', accountSid: 'AC' } }, tripwires: { hookPort: 8795 }, slack: { transport: 'http' } } as unknown as Config,
    secrets: { githubAppKey: 'k', githubSecret: 's', voiceToken: 'v', siriToken: 's', meetingToken: 'm', twilioAuthToken: 't', slack: { bot: 'b', user: 'u', signing: 's' } } as unknown as Secrets,
  }
  const routes = tunnelRoutes(settings)
  assert.deepEqual(routes.map(r => [r.name, r.port, r.paths, r.reach]), [
    ['github', 8789, ['/github'], 'internet'],
    ['voice', 8787, ['/mcp', '/voice'], 'internet'],
    ['hooks', 8795, ['/hook'], 'internet'],
    ['meeting', 8790, [], 'tailnet'],
    ['siri', 8794, [], 'tailnet'],
    ['sms', 8793, ['/sms'], 'internet'],
    ['slack', routes.at(-1)!.port, routes.at(-1)!.paths, 'internet'],
  ])
  assert.deepEqual(tunnelPlan(settings, { funnel: false, status: {} }, 'on').run, [['serve', '--bg', '--yes', '--tcp=8790', 'tcp://127.0.0.1:8790'], ['serve', '--bg', '--yes', '--tcp=8794', 'tcp://127.0.0.1:8794']])
})

test('the app lists each connector\'s settings in one fixed order', () => {
  const rows = APP_OPTIONS.filter(o => !['work', 'jobs', 'kagelets', 'away', 'privacy', 'updates', 'limits', 'claude'].includes(o.group)).map(o => `${o.group}:${o.key}`)
  assert.deepEqual(rows, [
    'slack:slack.bot', 'slack:slack.user', 'slack:slack.app', 'slack:slack.signing', 'slack:slack.transport',
    'sms:connectors.sms.on', 'sms:connectors.sms.provider', 'sms:connectors.sms.from', 'sms:connectors.sms.publicUrl', 'sms:connectors.sms.telnyxPublicKey', 'sms:telnyxApiKey', 'sms:connectors.sms.accountSid', 'sms:twilioAuthToken', 'sms:connectors.sms.perHour', 'sms:connectors.sms.perMinute', 'sms:connectors.sms.port',
    'email:connectors.email.on', 'email:connectors.email.address', 'email:connectors.email.ownerEmail', 'email:connectors.email.queue', 'email:connectors.email.region', 'email:aws.accessKeyId', 'email:aws.secretAccessKey',
    'voice:connectors.voice.on', 'voice:voiceToken', 'voice:connectors.voice.model', 'voice:connectors.voice.max', 'voice:connectors.voice.perHour', 'voice:connectors.voice.port',
    'siri:connectors.siri.on', 'siri:siriToken', 'siri:connectors.siri.waitSeconds', 'siri:connectors.siri.perHour', 'siri:connectors.siri.port',
    'whatsapp:connectors.whatsapp.on', 'whatsapp:connectors.whatsapp.model', 'whatsapp:connectors.whatsapp.checkMinutes', 'whatsapp:connectors.whatsapp.wahaUrl', 'whatsapp:connectors.whatsapp.hookPort',
    'github:connectors.github.login', 'github:connectors.github.accounts', 'github:connectors.github.perHour', 'github:connectors.github.port',
    'browser:connectors.browser.block', 'browser:connectors.browser.port',
    'jev:jevKey',
    'meeting:meetingToken', 'meeting:connectors.meeting.perHour', 'meeting:connectors.meeting.port',
  ])
})
