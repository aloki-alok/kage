export type Facts = {
  checkout: boolean
  foreignService: boolean
  orphanService: boolean
  hub: 'none' | 'ours' | 'other'
  current: boolean
  record: boolean
  settings: boolean
  chosen: boolean
}
export type Owner = 'ours' | 'theirs' | 'unclear' | 'none'

export function ownerOf(f: Facts): Owner {
  if (f.checkout || f.foreignService || f.hub === 'other') return 'theirs'
  if (f.orphanService && !f.chosen) return 'unclear'
  if (f.current || f.record) return 'ours'
  return f.settings && !f.chosen ? 'unclear' : 'none'
}
