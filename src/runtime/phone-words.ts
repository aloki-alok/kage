import { PHONE_HTTPS_PORT } from '../core/phone-knock.ts'

export const WORDS = {
  noTailscale: 'Tailscale is not on this computer.',
  portBusy: 'Another program on this computer uses the port Kage needs for phones.',
  portTaken: 'Another program on this computer uses the port Kage needs for phones, and the old address may still reach that program. Quit it, so Kage can hold the port.',
  notSavedOn: 'Kage could not save that, so phones stay off.',
  notSavedOpen: 'Kage could not save how phones are set up, so no phone gets in.',
  notSavedOff: 'Phones are off now, but Kage could not save that, so they turn on again when Kage next starts.',
  turningOn: 'Kage is still turning phones on.',
  stillRemoving: 'Phones are off. Kage is still removing its address from Tailscale.',
  signedAway: 'Phones are off. The old address goes away when Tailscale is running and signed in as before.',
  taggedAway: `Phones are off. This computer is tagged in Tailscale, so it has no owner and Kage leaves its old address. To remove it, run tailscale serve --https=${PHONE_HTTPS_PORT} off on this computer.`,
  notRemovedAtStop: 'Kage could not remove its address from Tailscale when it last stopped.',
  damaged: 'Kage could not read how phones were set up, so they are off. Turn them on again.',
  slow: 'Tailscale is slow to answer, so Kage cannot say yet whether phones get in.',
  broke: 'Kage hit an error while setting up phones. Turn them off and on again.',
  moved: (name: string) => `This computer's name in Tailscale changed, so your phones need the new address, https://${name}:${PHONE_HTTPS_PORT}. Add each phone again there.`,
} as const
