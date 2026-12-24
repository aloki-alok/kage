type Row = { name: string; state: string }
type Facts = { slackApp: boolean; googleApp: boolean; whatsapp: { reached: boolean; code?: number; status?: string } | undefined; githubInstalls?: number }
type Can = 'connect' | 'link' | 'disconnect' | 'install'

const linkable = (w: Facts['whatsapp']) => !!w?.reached && (w.code === 404 || (w.code === 200 && w.status !== 'WORKING'))

function canOf(r: Row, f: Facts): Can | undefined {
  const set = r.state === 'on' || r.state === 'waiting'
  switch (r.name) {
    case 'slack': return set ? 'disconnect' : f.slackApp ? 'connect' : undefined
    case 'github': return r.state === 'waiting' && f.githubInstalls === 0 ? 'install' : set ? 'disconnect' : 'connect'
    case 'google': return set ? 'disconnect' : r.state === 'trouble' && f.googleApp ? 'connect' : undefined
    case 'browser': return set ? 'disconnect' : undefined
    case 'whatsapp': return r.state !== 'unset' && linkable(f.whatsapp) ? 'link' : undefined
    default: return undefined
  }
}

export const withCan = <T extends Row>(rows: T[], facts: Facts): (T & { can?: Can })[] =>
  rows.map(r => { const can = canOf(r, facts); return can ? { ...r, can } : r })
