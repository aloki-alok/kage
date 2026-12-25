const FILES: Record<string, string> = { slack: 'slack', github: 'github', email: 'gmail', whatsapp: 'whatsapp', chrome: 'chrome', browser: 'chrome', calendar: 'googlecalendar', google: 'google', siri: 'siri' }

export const logoFor = (connector: string): string | undefined => (Object.hasOwn(FILES, connector) ? `/logos/${FILES[connector]}.svg` : undefined)

const GLYPHS: Record<string, 'call' | 'mac' | 'dm' | 'meet' | 'filter'> = { voice: 'call', mac: 'mac', screen: 'mac', sms: 'dm', meeting: 'meet', jev: 'filter' }

export const glyphForConnector = (connector: string) => (Object.hasOwn(GLYPHS, connector) ? GLYPHS[connector] : undefined)
