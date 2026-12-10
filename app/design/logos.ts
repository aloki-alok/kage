const FILES: Record<string, string> = { slack: 'slack', github: 'github', email: 'gmail', whatsapp: 'whatsapp', chrome: 'chrome', browser: 'chrome', calendar: 'googlecalendar', google: 'gmail' }

export const logoFor = (connector: string): string | undefined => (Object.hasOwn(FILES, connector) ? `/logos/${FILES[connector]}.svg` : undefined)

const GLYPHS: Record<string, 'call' | 'siri' | 'mac' | 'dm' | 'meet'> = { voice: 'call', siri: 'siri', mac: 'mac', screen: 'mac', sms: 'dm', meeting: 'meet' }

export const glyphForConnector = (connector: string) => (Object.hasOwn(GLYPHS, connector) ? GLYPHS[connector] : undefined)
