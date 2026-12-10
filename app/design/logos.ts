const FILES: Record<string, string> = { slack: 'slack', github: 'github', email: 'gmail', whatsapp: 'whatsapp', chrome: 'chrome', browser: 'chrome', calendar: 'googlecalendar', google: 'gmail' }

export const logoFor = (connector: string): string | undefined => (Object.hasOwn(FILES, connector) ? `/logos/${FILES[connector]}.svg` : undefined)
