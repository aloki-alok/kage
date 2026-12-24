type Row = { name: string; state: string }
type Facts = { slackApp: boolean; googleApp: boolean; githubReady: boolean; whatsapp: { reached: boolean; code?: number; status?: string } | undefined }
type Can = 'connect' | 'link' | 'disconnect'

const linkable = (w: Facts['whatsapp']) => !!w?.reached && (w.code === 404 || (w.code === 200 && w.status !== 'WORKING'))

function canOf(r: Row, f: Facts): Can | undefined {
  switch (r.name) {
    case 'slack': return r.state === 'on' ? 'disconnect' : f.slackApp ? 'connect' : undefined
    case 'github': return r.state === 'on' ? 'disconnect' : f.githubReady ? 'connect' : undefined
    case 'google': return r.state === 'on' ? 'disconnect' : r.state === 'trouble' && f.googleApp ? 'connect' : undefined
    case 'browser': return r.state === 'on' ? 'disconnect' : undefined
    case 'whatsapp': return r.state !== 'unset' && linkable(f.whatsapp) ? 'link' : undefined
    default: return undefined
  }
}

export const withCan = <T extends Row>(rows: T[], facts: Facts): (T & { can?: Can })[] =>
  rows.map(r => { const can = canOf(r, facts); return can ? { ...r, can } : r })
