import { SLACK_PATH } from './slack-transport.ts'

export const PORTS = { voice: 8787, github: 8789, meeting: 8790, browser: 8791, sms: 8793, siri: 8794 } as const satisfies Partial<Record<ConnectorName, number>>

type Row = {
  docs: string
  setup: 'walked' | 'signed-in' | 'asked'
  switched: boolean
  reply: 'mail' | 'wa' | 'voice' | 'sms' | 'gh' | null
  health: string | null
  tunnel: { paths: readonly string[]; reach: 'internet' | 'tailnet' } | null
  offNote: string | null
  noSignIn: string | null
}

export const CONNECTORS = {
  github: {
    docs: 'Voice and calls', setup: 'walked', switched: false, reply: 'gh', health: 'github', tunnel: { paths: ['/github'], reach: 'internet' },
    offNote: 'The sign-in stays in your GitHub settings until you revoke it at github.com/settings/applications.',
    noSignIn: null,
  },
  browser: {
    docs: 'Voice and calls', setup: 'walked', switched: false, reply: null, health: null, tunnel: null,
    offNote: 'The extension stays in Chrome until you remove it at chrome://extensions.',
    noSignIn: 'The browser links by installing the Kage extension in Chrome.',
  },
  email: {
    docs: 'Email', setup: 'asked', switched: true, reply: 'mail', health: 'email', tunnel: null,
    offNote: 'The SES receiving rule and the SQS queue stay in AWS until you delete them there.',
    noSignIn: 'Email uses an Amazon SES address, and has no sign-in.',
  },
  voice: {
    docs: 'Voice and calls', setup: 'asked', switched: true, reply: 'voice', health: 'voice', tunnel: { paths: ['/mcp', '/voice'], reach: 'internet' },
    offNote: 'Its public route stays open until you run kage tunnel on.',
    noSignIn: 'Voice has no sign-in. It uses a token Kage makes for your voice agent.',
  },
  siri: {
    docs: 'Ask Kage from Siri', setup: 'asked', switched: true, reply: null, health: 'siri', tunnel: { paths: [], reach: 'tailnet' },
    offNote: 'Its tailnet route stays open until you run kage tunnel on. Your Shortcut keeps the token until you delete it.',
    noSignIn: 'Siri has no sign-in. It uses a token Kage makes for your Shortcut.',
  },
  whatsapp: {
    docs: 'WhatsApp', setup: 'asked', switched: true, reply: 'wa', health: 'whatsapp', tunnel: null,
    offNote: 'The WAHA bridge keeps running in Docker until you stop its container.',
    noSignIn: 'WhatsApp links by scanning a QR code from the WhatsApp bridge, and the app cannot show that code yet.',
  },
  meeting: {
    docs: 'Voice and calls', setup: 'asked', switched: false, reply: null, health: 'meetings', tunnel: { paths: [], reach: 'tailnet' },
    offNote: null,
    noSignIn: 'The meeting bot uses a token Kage makes, and has no sign-in.',
  },
  sms: {
    docs: 'SMS', setup: 'asked', switched: true, reply: 'sms', health: 'sms', tunnel: { paths: ['/sms'], reach: 'internet' },
    offNote: 'The number keeps its webhook at your provider until you change it there.',
    noSignIn: 'SMS uses your Twilio or Telnyx account keys, and has no sign-in.',
  },
  slack: {
    docs: 'Slack and identity', setup: 'signed-in', switched: false, reply: null, health: 'slack', tunnel: { paths: [SLACK_PATH], reach: 'internet' },
    offNote: null,
    noSignIn: null,
  },
  google: {
    docs: 'Connect Google, GitHub and Slack from the app', setup: 'signed-in', switched: false, reply: null, health: null, tunnel: null,
    offNote: 'The grant stays in your Google account until you remove it at myaccount.google.com/permissions.',
    noSignIn: null,
  },
} as const satisfies Record<string, Row>

export type ConnectorName = keyof typeof CONNECTORS
export type ConnectorsWith<Field> = { [N in ConnectorName]: (typeof CONNECTORS)[N] extends Field ? N : never }[ConnectorName]
export type ConnectorReply = NonNullable<(typeof CONNECTORS)[ConnectorName]['reply']>
export type HealthConnector = NonNullable<(typeof CONNECTORS)[ConnectorName]['health']>
export type Switched = ConnectorsWith<{ switched: true }>

export const CONNECTOR_NAMES = Object.keys(CONNECTORS) as ConnectorName[]
export const SWITCHED = CONNECTOR_NAMES.filter((name): name is Switched => CONNECTORS[name].switched)
export const isConnectorName = (name: string): name is ConnectorName => Object.hasOwn(CONNECTORS, name)
