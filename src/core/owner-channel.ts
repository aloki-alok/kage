export type Say = (text: string) => Promise<boolean>
type OwnerApp = 'slack' | 'whatsapp'

export function ownerChannel(o: { pick: () => OwnerApp | undefined; slack: Say; whatsapp?: Say; onWhatsapp?: (text: string) => void; defer?: (text: string) => boolean; park?: (text: string) => void | Promise<void> }) {
  return {
    async say(text: string, force = false): Promise<boolean> {
      if (!force && o.defer?.(text) && o.park) { await o.park(text); return true }
      if (o.pick() === 'whatsapp' && o.whatsapp && await o.whatsapp(text).catch(() => false)) { o.onWhatsapp?.(text); return true }
      return o.slack(text)
    },
  }
}
