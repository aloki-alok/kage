export type Say = (text: string) => Promise<boolean>
type OwnerApp = 'slack' | 'whatsapp' | 'app'

export function ownerChannel(o: { pick: () => OwnerApp | undefined; slack: Say; whatsapp?: Say; onWhatsapp?: (text: string) => void; app?: { holds: () => boolean; keep: (text: string) => boolean } }) {
  return {
    async say(text: string): Promise<boolean> {
      if (o.pick() === 'app' && o.app?.holds() && o.app.keep(text)) return true
      if (o.pick() === 'whatsapp' && o.whatsapp && await o.whatsapp(text).catch(() => false)) { o.onWhatsapp?.(text); return true }
      return o.slack(text)
    },
  }
}
