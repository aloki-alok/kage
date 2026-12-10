type Row = { name: string; state: string }
type Facts = { slackApp: boolean; googleApp: boolean; githubReady: boolean; whatsapp: { reached: boolean; status?: string } | undefined }
type Can = 'connect' | 'link'

function canOf(r: Row, f: Facts): Can | undefined {
  switch (r.name) {
    case 'slack': return r.state !== 'on' && f.slackApp ? 'connect' : undefined
    case 'github': return r.state !== 'on' && f.githubReady ? 'connect' : undefined
    case 'google': return r.state === 'trouble' && f.googleApp ? 'connect' : undefined
    case 'whatsapp': return r.state !== 'unset' && f.whatsapp?.reached && f.whatsapp.status !== 'WORKING' ? 'link' : undefined
    default: return undefined
  }
}

export const withCan = <T extends Row>(rows: T[], facts: Facts): (T & { can?: Can })[] =>
  rows.map(r => { const can = canOf(r, facts); return can ? { ...r, can } : r })
