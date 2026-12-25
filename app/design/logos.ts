const FILES: Record<string, string> = { slack: 'slack.svg', github: 'github.svg', email: 'gmail.svg', whatsapp: 'whatsapp.svg', chrome: 'chrome.svg', browser: 'chrome.svg', calendar: 'googlecalendar.svg', google: 'google.svg', siri: 'siri.svg', jev: 'jev.png' }

export const logoFor = (connector: string): string | undefined => (Object.hasOwn(FILES, connector) ? `/logos/${FILES[connector]}` : undefined)

const GLYPHS: Record<string, 'call' | 'mac' | 'dm' | 'meet'> = { voice: 'call', mac: 'mac', screen: 'mac', sms: 'dm', meeting: 'meet' }

export const glyphForConnector = (connector: string) => (Object.hasOwn(GLYPHS, connector) ? GLYPHS[connector] : undefined)
