export type Say = (text: string, noted?: boolean) => Promise<boolean>
type OwnerApp = 'slack' | 'whatsapp' | 'app'

export function ownerChannel(o: { pick: () => OwnerApp | undefined; slack: Say; whatsapp?: Say; onWhatsapp?: (text: string) => void; app?: { holds: () => boolean; keep: (text: string) => boolean }; defer?: (text: string) => boolean; park?: (text: string) => void | Promise<void>; quiet?: (text: string) => boolean }) {
  return {
    async say(text: string, force = false, noted = true): Promise<boolean> {
      if (!force && o.quiet?.(text)) return true
      if (noted && o.pick() === 'app' && o.app?.holds() && o.app.keep(text)) return true
      if (!force && o.defer?.(text) && o.park) { await o.park(text); return true }
      if (o.pick() === 'whatsapp' && o.whatsapp && await o.whatsapp(text).catch(() => false)) { if (noted) o.onWhatsapp?.(text); return true }
      return o.slack(text, noted)
    },
  }
}
